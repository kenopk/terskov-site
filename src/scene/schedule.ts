/**
 * Планирование работы сцены без three и DOM (проверяется в node):
 * - какие модели витрины греть заранее (текущая, следующая, предыдущая при
 *   прокрутке вверх) — QA-4 П2-6;
 * - очередь прогрева: тяжёлые шаги на главном потоке (разбор GLB + подготовка,
 *   компиляция шейдеров) — по одному за слот простоя и не во время прокрутки;
 *   модель текущей главы — сразу;
 * - когда кадр холста обязателен (дрон или модель только что ушли из кадра —
 *   иначе на холсте остаётся их последний кадр, QA-4 П2-1).
 */
import { neighbours } from './showcase-math.ts';

/** Прилёт модели закончился — с этого прогресса греем следующую главу. */
export const WARM_NEXT_AT = 0.15;
/** Прокрутка «затихла»: столько мс без события scroll. */
export const QUIET_MS = 180;
/** Дрон-курьер считается ушедшим из кадра (не рисуется) с этой доли ухода. */
export const COURIER_HIDDEN = 0.995;

/**
 * Модели, которые должны быть готовы (текущая первой). Следующая — после
 * прилёта текущей (p ≥ 0,15); предыдущая — когда посетитель идёт вверх и уже
 * прошёл точку сборки (p ≤ 0,85). Все — из «защищённых» LRU (текущая и соседи),
 * так что в памяти по-прежнему ≤ 3.
 */
export function warmTargets(
  order: readonly string[],
  id: string | null,
  progress: number,
  prevProgress: number,
): string[] {
  if (id === null || !order.includes(id)) return [];
  const [before, after] = neighbours(order, id);
  const out = [id];
  if (after && progress >= WARM_NEXT_AT) out.push(after);
  if (before && progress < prevProgress && progress <= 0.85) out.push(before);
  return out;
}

/** Прокрутка затихла (последнее событие scroll раньше quietMs назад). */
export function isQuiet(now: number, lastScrollAt: number, quietMs = QUIET_MS): boolean {
  return now - lastScrollAt >= quietMs;
}

/* ---------- очередь прогрева ---------- */

export interface WarmJob {
  /** Глава (id проекта). */
  id: string;
  /** Шаг (для HUD и отладки). */
  stage: 'parse' | 'compile';
  run(): Promise<void> | void;
  /** Задачу сняли (глава больше не нужна) — освободить ресурсы. */
  drop?(): void;
}

export interface WarmQueueOptions {
  /** Запланировать pump: urgent — как можно скорее (setTimeout 0), иначе — в простое. */
  schedule(pump: () => void, urgent: boolean): void;
  /** Прокрутка затихла — можно делать необязательную работу. */
  quiet(): boolean;
  /** Модель нужна прямо сейчас (текущая глава). */
  urgent(id: string): boolean;
  /** Модель ещё нужна (текущая или соседняя глава); иначе задача снимается. */
  wanted(id: string): boolean;
  /**
   * v10 (QA-6 №2): и срочные шаги — только в тишине (никакого разбора и компиляции
   * в кадрах прокрутки; до готовности страница держит постер). Срочность тогда
   * лишь ставит шаг первым и планирует его без ожидания простоя.
   */
  strictQuiet?: boolean;
  /**
   * v11: порядок несрочных шагов — меньше раньше (расстояние главы от текущей
   * вперёд): компиляция ближней модели не ждёт разбора дальних. Без него — по
   * очереди постановки.
   */
  rank?(id: string): number;
}

/**
 * Очередь тяжёлых шагов: строго по одному (следующий — после завершения
 * предыдущего, в новом слоте), срочные (текущая глава) — первыми и без ожидания
 * простоя; несрочные — только когда прокрутка затихла.
 */
export class WarmQueue {
  private jobs: WarmJob[] = [];
  private running = false;
  private scheduled = false;
  private scheduledUrgent = false;
  /** Выполнено шагов (для тестов и HUD). */
  done = 0;

  private o: WarmQueueOptions;

  constructor(o: WarmQueueOptions) {
    this.o = o;
  }

  get size(): number {
    return this.jobs.length + (this.running ? 1 : 0);
  }

  /** Стадии в очереди (для HUD): «id:stage». */
  describe(): string {
    return this.jobs.map((j) => `${j.id}:${j.stage}`).join(' ') || '—';
  }

  push(job: WarmJob): void {
    this.jobs = this.jobs.filter((j) => j.id !== job.id);
    this.jobs.push(job);
    this.kick();
  }

  /** Срочность могла измениться (смена главы) — перепланировать. */
  kick(): void {
    if (this.running || this.jobs.length === 0) return;
    const urgent =
      this.jobs.some((j) => this.o.urgent(j.id)) && (!this.o.strictQuiet || this.o.quiet());
    // Уже запланировано с той же или большей срочностью — ничего не делать.
    if (this.scheduled && (this.scheduledUrgent || !urgent)) return;
    this.scheduled = true;
    this.scheduledUrgent = urgent;
    this.o.schedule(() => this.pump(), urgent);
  }

  /** Один шаг: снять ненужные, взять срочный или (в тишине) первый по очереди. */
  pump(): void {
    this.scheduled = false;
    this.scheduledUrgent = false;
    if (this.running) return;
    const keep: WarmJob[] = [];
    for (const j of this.jobs) {
      if (this.o.wanted(j.id)) keep.push(j);
      else j.drop?.();
    }
    this.jobs = keep;
    if (keep.length === 0) return;
    if (this.o.strictQuiet && !this.o.quiet()) {
      // Идёт прокрутка — ни одного шага; повтор в простое (не setTimeout 0 по кругу).
      this.scheduled = true;
      this.o.schedule(() => this.pump(), false);
      return;
    }
    let job = keep.find((j) => this.o.urgent(j.id));
    if (!job) {
      if (!this.o.quiet()) {
        this.kick(); // попробовать в следующем простое
        return;
      }
      job = keep[0] as WarmJob;
      if (this.o.rank) {
        let best = this.o.rank(job.id);
        for (const j of keep) {
          const r = this.o.rank(j.id);
          if (r < best) {
            best = r;
            job = j;
          }
        }
      }
    }
    const picked = job;
    this.jobs = keep.filter((j) => j !== picked);
    this.running = true;
    const finish = () => {
      this.running = false;
      this.done++;
      this.kick();
    };
    try {
      const r = picked.run();
      if (r && typeof (r as Promise<void>).then === 'function')
        (r as Promise<void>).then(finish, finish);
      else finish();
    } catch {
      finish();
    }
  }
}

/* ---------- кадр холста ---------- */

export interface DrawInput {
  /** Дрон на экране в этом кадре. */
  onScreen: boolean;
  /** Был на экране в прошлом кадре. */
  wasOnScreen: boolean;
  /** Переходные процессы дрона (перелёт, проявление, раскрутка, курьер). */
  transient: boolean;
  /** Непрерывная анимация дрона (винты, висение). */
  continuous: boolean;
  needsRender: boolean;
  /** Модель витрины в кадре сейчас / в прошлом кадре. */
  scVisible: boolean;
  scWasVisible: boolean;
  scDirty: boolean;
  scAnimating: boolean;
  /** v10: кадр диска солнца сменился (диск рисует этот холст). */
  sunDirty?: boolean;
  /**
   * v10 (QA-6 №3): кадр дрона сейчас «не по графику» (крейсер вне героя и без
   * витрины, предел DRONE_CRUISE_FPS не прошёл) — пропустить кадр дрона.
   */
  droneCapped?: boolean;
  /** Предел и для переходных кадров (перелёт при прокрутке) — слабые машины; иначе только для непрерывных. */
  droneCapAll?: boolean;
}

/**
 * Рисовать ли кадр холста (дрон + витрина). Холст держит последний кадр, поэтому
 * кадр нужен и тогда, когда дрон или модель только что ушли из кадра: иначе их
 * последнее положение «застывает» на холсте (QA-4 П2-1: дрон в кадре первой
 * главы — модель ещё не загрузилась, дрон улетел за край, а кадр не перерисован).
 */
export function drawPlan(i: DrawInput): { drone: boolean; showcase: boolean; render: boolean } {
  const skip =
    !!i.droneCapped && !i.needsRender && (!!i.droneCapAll || !i.transient);
  const drone = i.onScreen && (i.transient || i.continuous || i.needsRender) && !skip;
  const showcase = i.scVisible && (i.scDirty || i.scAnimating || i.needsRender);
  const droneGone = !i.onScreen && i.wasOnScreen;
  const showcaseGone = !i.scVisible && i.scWasVisible;
  const sun = !!i.sunDirty;
  return { drone, showcase, render: drone || showcase || droneGone || showcaseGone || sun };
}
