/**
 * Размерная цепь опыта (spec §9): пререндер рисует её на дату сборки; здесь —
 * «сейчас» по часам посетителя: конец оси, засечки, длина открытого размера
 * («по настоящее время») и его подпись. Если месяц совпадает со сборкой — ничего
 * не меняется. После смены языка — заново (подписи из словаря соседнего языка
 * сделаны на дату сборки). Данные — data-chain-data (пререндер), математика —
 * src/lib/chain.ts.
 */
import {
  chainGeometry,
  formatDuration,
  monthKey,
  tickLabel,
  type ChainInput,
  type DurationWords,
} from '../lib/chain';

interface ChainData {
  items: ChainInput[];
  words: Record<'ru' | 'en', { words: DurationWords; monthNames: string[] }>;
}

export function refreshChain(now = new Date()): void {
  const fig = document.querySelector<HTMLElement>('[data-chain]');
  if (!fig?.dataset.chainData) return;
  const nowKey = monthKey(now);
  if (fig.dataset.chainEnd === nowKey) return;
  let data: ChainData;
  try {
    data = JSON.parse(fig.dataset.chainData) as ChainData;
  } catch {
    return;
  }
  const g = chainGeometry(data.items, nowKey);
  const lang = document.documentElement.lang === 'en' ? 'en' : 'ru';
  const w = data.words[lang];
  const text = (el: Element | null, value: string) => {
    // Подпись — внутри span[data-t] (переводимый текст), иначе сам узел.
    const target = el?.querySelector<HTMLElement>('[data-t]') ?? el;
    if (target && target.textContent !== value) target.textContent = value;
  };
  fig.querySelectorAll<HTMLElement>('[data-chain-span]').forEach((el, i) => {
    const s = g.spans[i];
    if (!s) return;
    el.style.setProperty('--a', s.a.toFixed(4));
    el.style.setProperty('--b', s.b.toFixed(4));
    text(el.querySelector('[data-chain-len]'), formatDuration(s.months, w.words));
  });
  const ticks = Array.from(fig.querySelectorAll<HTMLElement>('.chain__tick'));
  const byMonth = new Map(g.ticks.map((t) => [t.month, t]));
  const end = g.ticks.at(-1);
  ticks.forEach((el, i) => {
    if (i === ticks.length - 1 && end) {
      el.dataset.month = end.month;
      el.style.setProperty('--x', '1');
      text(el.querySelector('.chain__tick-label'), tickLabel(end, w.monthNames));
      return;
    }
    const t = byMonth.get(el.dataset.month ?? '');
    if (t) el.style.setProperty('--x', t.x.toFixed(4));
  });
}
