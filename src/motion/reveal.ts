/**
 * Проявление текста и блоков (storyboard §2 выноски, §4, §6, §7):
 * заголовки — пословно из-под маски, абзацы — пословно прозрачностью,
 * блоки и строки — по очереди, листы — «выезд» бумаги от оси сетки,
 * ключевой факт (70 %) — набирает тон по прокрутке. Анимируются только transform и opacity.
 * Скрытые начальные состояния ставит JS прямо перед анимацией; без JS
 * всё видно сразу. reduced-motion — только прозрачность за 0,2 с.
 */
import { gsap, ScrollTrigger, SplitText } from './gsap';
import { motion, T } from './env';
import { signature } from '../../motion-tokens.json';

const NS = signature.nameSpeed;
const SC = signature.scanReveal;

const splits = new Set<SplitText>();
const intros = new Set<gsap.core.Animation>();
let created: ScrollTrigger[] = [];

/**
 * Страховка появлений (QA-3 П1-1): элемент в окне, а его анимация не стартовала за
 * FAILSAFE_MS — запускаем сами. Так последние секции (контакты) появляются, даже
 * если старт триггера оказался за пределом прокрутки или посчитан до
 * окончательной высоты страницы.
 */
const FAILSAFE_MS = 600;
interface Pending {
  play: () => void;
  timer: number;
}
const pending = new Map<Element, Pending[]>();
let watcher: IntersectionObserver | null = null;

function watch(el: Element, play: () => void): void {
  watcher ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const list = pending.get(e.target);
        if (!list) continue;
        for (const rec of list) {
          clearTimeout(rec.timer);
          if (e.isIntersecting) rec.timer = window.setTimeout(rec.play, FAILSAFE_MS);
        }
      }
    },
    // «В окне» — хоть край элемента виден (rootMargin не берём: в iframe он не работает).
    { threshold: 0 },
  );
  const list = pending.get(el);
  if (list) list.push({ play, timer: 0 });
  else {
    pending.set(el, [{ play, timer: 0 }]);
    watcher.observe(el);
  }
}

function unwatch(el: Element, play: () => void): void {
  const list = pending.get(el);
  if (!list) return;
  const rest = list.filter((r) => {
    if (r.play !== play) return true;
    clearTimeout(r.timer);
    return false;
  });
  if (rest.length) pending.set(el, rest);
  else {
    pending.delete(el);
    watcher?.unobserve(el);
  }
}

function stopWatching(): void {
  pending.forEach((list) => list.forEach((r) => clearTimeout(r.timer)));
  pending.clear();
  watcher?.disconnect();
  watcher = null;
}

const k = () => motion.k;
const px = (v: string) => parseFloat(v);

function track(anim: gsap.core.Animation): gsap.core.Animation {
  intros.add(anim);
  anim.eventCallback('onComplete', () => intros.delete(anim));
  return anim;
}

/** Заголовок: слова поднимаются из-под маски. Возвращает таймлайн (paused). */
function headingTl(el: HTMLElement): gsap.core.Timeline {
  const tl = gsap.timeline({ paused: true });
  if (motion.reduced) {
    tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: T.duration.reducedFade, ease: 'none' });
    return tl;
  }
  const split = SplitText.create(el, { type: 'words', mask: 'words', aria: 'auto' });
  splits.add(split);
  const words = split.words;
  const each = Math.min(
    T.stagger.headingWord,
    T.stagger.headingWordMaxTotal / Math.max(1, words.length),
  );
  tl.fromTo(
    words,
    { yPercent: px(T.distance.headingRise) },
    { yPercent: 0, duration: T.text.heading.duration * k(), ease: 'lift', stagger: each },
  ).eventCallback('onComplete', () => {
    split.revert();
    splits.delete(split);
  });
  return tl;
}

/**
 * Имя «на скорости» (motion S2, F4): буквы влетают справа со сжатием и наклоном,
 * поверх слова проходит световая трасса справа налево (в сторону влёта дрона).
 * В конце имя видно целиком и без наклона, split.revert() возвращает обычный текст.
 */
function nameSpeedTl(el: HTMLElement): gsap.core.Timeline {
  const tl = gsap.timeline({ paused: true });
  // Слово — неразрывное (hybrid.css .name-word): иначе буквы при width: min-content
  // переносятся по одной и имя на миг встаёт в столбик (QA-3 П1-3).
  const split = SplitText.create(el, {
    type: 'words,chars',
    wordsClass: 'name-word',
    aria: 'auto',
  });
  splits.add(split);
  const chars = split.chars;
  const each = Math.min(NS.stagger, NS.staggerMaxTotal / Math.max(1, chars.length));
  tl.fromTo(
    chars,
    {
      x: NS.from.x,
      skewX: NS.from.skewX,
      scaleX: NS.from.scaleX,
      opacity: NS.from.opacity,
      transformOrigin: '0% 100%',
    },
    {
      x: 0,
      skewX: 0,
      scaleX: 1,
      opacity: 1,
      duration: NS.duration * k(),
      ease: NS.ease,
      stagger: { each, from: 'end' },
    },
    0,
  );
  // Световая трасса: слой поверх имени (создаётся здесь, удаляется по окончании).
  const box = el.parentElement;
  if (box) {
    const streak = document.createElement('span');
    streak.className = 'name-streak';
    streak.setAttribute('aria-hidden', 'true');
    box.append(streak);
    tl.fromTo(
      streak,
      { xPercent: 120, opacity: 0 },
      {
        keyframes: { opacity: [0, NS.streak.peakOpacity, 0] },
        xPercent: -20,
        duration: NS.streak.duration,
        ease: NS.streak.ease,
        onComplete: () => streak.remove(),
      },
      0.05,
    );
  }
  tl.eventCallback('onComplete', () => {
    split.revert();
    splits.delete(split);
  });
  return tl;
}

/**
 * Скан-проявление заголовка (motion S6, F5): по каждой строке слева направо идёт
 * светлая линия 1 px с ореолом, текст открывается за ней мягкой маской (край 12 %)
 * и поднимается на 0,35em. Строки — по очереди. После — split.revert().
 */
function scanHeadingTl(el: HTMLElement): gsap.core.Timeline {
  const tl = gsap.timeline({ paused: true });
  const split = SplitText.create(el, { type: 'lines', mask: 'lines', aria: 'auto' });
  splits.add(split);
  const edge = parseFloat(SC.softEdge) || 12;
  (split.lines as HTMLElement[]).forEach((line, i) => {
    const holder = line.parentElement ?? line;
    const beam = document.createElement('span');
    beam.className = 'scan-beam';
    beam.setAttribute('aria-hidden', 'true');
    holder.style.position = 'relative';
    holder.append(beam);
    const state = { s: -edge };
    const paint = () => {
      const m = `linear-gradient(90deg, #000 ${state.s}%, transparent ${state.s + edge}%)`;
      line.style.setProperty('mask-image', m);
      line.style.setProperty('-webkit-mask-image', m);
    };
    paint();
    const at = i * SC.heading.stagger;
    const dur = SC.heading.duration * k();
    tl.to(state, { s: 100, duration: dur, ease: SC.line.ease, onUpdate: paint }, at)
      .fromTo(line, { y: SC.heading.riseFrom }, { y: 0, duration: dur, ease: SC.rise.ease }, at)
      // Луч едет transform-ом (x в px ширины строки, считается при старте), не left:
      // left в каждом кадре — пересчёт раскладки строки.
      .fromTo(
        beam,
        { x: 0, opacity: 1 },
        { x: () => holder.clientWidth, duration: dur, ease: SC.line.ease },
        at,
      )
      .to(beam, { opacity: 0, duration: SC.line.fadeOut, ease: 'none' }, at + dur - 0.05);
  });
  tl.eventCallback('onComplete', () => {
    (split.lines as HTMLElement[]).forEach((l) => {
      l.style.removeProperty('mask-image');
      l.style.removeProperty('-webkit-mask-image');
    });
    el.querySelectorAll('.scan-beam').forEach((b) => b.remove());
    split.revert();
    splits.delete(split);
  });
  return tl;
}

/** Абзац: слова проявляются (телефон — строки). */
function paragraphTl(el: HTMLElement): gsap.core.Timeline {
  const tl = gsap.timeline({ paused: true });
  if (motion.reduced) {
    tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: T.duration.reducedFade, ease: 'none' });
    return tl;
  }
  const byLines = motion.mobile;
  const split = SplitText.create(el, { type: byLines ? 'lines' : 'words', aria: 'auto' });
  splits.add(split);
  const parts = byLines ? split.lines : split.words;
  const each = byLines
    ? T.stagger.paragraphLinesEach
    : T.stagger.paragraphWordsTotal / Math.max(1, parts.length);
  tl.fromTo(
    parts,
    { opacity: 0, y: T.distance.paragraphRise },
    { opacity: 1, y: 0, duration: T.text.paragraph.duration * k(), ease: 'lift', stagger: each },
  ).eventCallback('onComplete', () => {
    split.revert();
    splits.delete(split);
  });
  return tl;
}

/** Блоки по очереди (stagger с потолком суммарной задержки). */
function staggerTl(items: HTMLElement[], rows: boolean): gsap.core.Timeline {
  const tl = gsap.timeline({ paused: true });
  if (!items.length) return tl;
  if (motion.reduced) {
    tl.fromTo(
      items,
      { opacity: 0 },
      {
        opacity: 1,
        duration: T.duration.reducedFade,
        ease: 'none',
        onStart: () => items.forEach((it) => it.classList.add('is-drawn')),
      },
    );
    return tl;
  }
  const each = rows ? T.stagger.projectRowsEach : T.stagger.blocksEach;
  const max = rows ? T.stagger.projectRowsMaxTotal : T.stagger.blocksMaxTotal;
  tl.fromTo(
    items,
    { opacity: 0, y: px(T.distance.blockRise) },
    {
      opacity: 1,
      y: 0,
      duration: T.blocks.enter.duration * k(),
      ease: 'lift',
      stagger: Math.min(each, max / items.length),
      clearProps: 'transform,opacity',
      onStart: () => items.forEach((it) => it.classList.add('is-drawn')),
    },
  );
  return tl;
}

/**
 * Появление один раз: по триггеру прокрутки или по страховке, что раньше.
 * Старт в clamp(): если «top 82%» недостижим (элемент у самого низа страницы),
 * триггер срабатывает на максимальной прокрутке, а не никогда.
 */
function onEnter(trigger: Element, start: string, play: () => void): void {
  let done = false;
  let st: ScrollTrigger | null = null;
  const fire = () => {
    if (done) return;
    done = true;
    unwatch(trigger, fire);
    st?.kill();
    play();
  };
  st = ScrollTrigger.create({ trigger, start: `clamp(${start})`, once: true, onEnter: fire });
  created.push(st);
  if (!done) watch(trigger, fire);
}

/** Секции ниже героя: вешается один раз после загрузки. */
export function initScrollReveals(root: ParentNode = document): void {
  const start = T.scroll.scrollTrigger.revealStart;
  const blocksStart = T.scroll.scrollTrigger.blocksStart;

  // Листы: бумага «выезжает» от оси (scaleX от края у оси), затем содержимое.
  root.querySelectorAll<HTMLElement>('[data-sheet]').forEach((sheet) => {
    const paper = sheet.querySelector<HTMLElement>('.sheet__paper');
    // Лист уже на экране при загрузке — без анимации (иначе текст на миг лёг бы на фото).
    if (!paper || motion.reduced || motion.mobile) return;
    if (sheet.getBoundingClientRect().top < window.innerHeight) return;
    const from = sheet.dataset.sheet === 'right' ? 'left center' : 'right center';
    gsap.set(paper, { scaleX: 0, transformOrigin: from });
    // Бумага стартует, как только край листа вошёл в окно, и успевает раньше текста (top 82%).
    onEnter(sheet, 'top bottom', () =>
      gsap.to(paper, { scaleX: 1, duration: T.duration.base * k(), ease: 'glide' }),
    );
  });

  // Заголовки (кроме героя) + абзац-лид секции сразу за ним.
  root.querySelectorAll<HTMLElement>('[data-reveal="heading"]').forEach((h) => {
    if (h.closest('.section--hero')) return;
    const isKeyFact = h.closest('.section--ru70') !== null;
    if (isKeyFact) return keyFact(h);
    const tl = motion.reduced ? headingTl(h) : scanHeadingTl(h);
    onEnter(h, start, () => track(tl.play()));
  });

  root.querySelectorAll<HTMLElement>('main .lead').forEach((p) => {
    if (p.closest('.section--hero')) return;
    const tl = paragraphTl(p);
    onEnter(p, start, () => track(tl.delay(T.delay.headingToParagraph).play()));
  });

  root.querySelectorAll<HTMLElement>('[data-reveal="block"]').forEach((b) => {
    if (b.closest('.section--hero')) return;
    const tl = staggerTl([b], false);
    onEnter(b, blocksStart, () => track(tl.play()));
  });

  // Группы элементов: строки индекса, навыки, опыт, контакты, авторы.
  const groups = new Map<Element, HTMLElement[]>();
  root.querySelectorAll<HTMLElement>('[data-reveal-item]').forEach((it) => {
    const parent = it.parentElement!;
    groups.set(parent, [...(groups.get(parent) ?? []), it]);
  });
  for (const [parent, items] of groups) {
    const rows = parent.classList.contains('pindex__list');
    const tl = staggerTl(items, rows);
    onEnter(parent, blocksStart, () => track(tl.delay(T.delay.paragraphToBlocks).play()));
  }
  // Текста на голом небе ниже героя больше нет: ru70 и контакты — на листах (К4).
}

/** Ключевой факт: слова набирают тон по прокрутке (только opacity). */
function keyFact(el: HTMLElement): void {
  if (motion.reduced) return;
  // С одометром «70 %» слова не режем (колонки цифр внутри) — тон набирает строка целиком.
  if (el.querySelector('[data-odometer]')) {
    const tween = gsap.fromTo(
      el,
      { opacity: T.opacity.keyFactWordFrom },
      { opacity: 1, ease: 'none', paused: true },
    );
    created.push(
      ScrollTrigger.create({
        trigger: el,
        start: T.text.keyFact.start,
        end: T.text.keyFact.end,
        scrub: T.text.keyFact.scrub,
        animation: tween,
        onLeave: () => {
          tween.progress(1);
        },
      }),
    );
    return;
  }
  const split = SplitText.create(el, { type: 'words', aria: 'auto' });
  splits.add(split);
  const tween = gsap.fromTo(
    split.words,
    { opacity: T.opacity.keyFactWordFrom },
    { opacity: 1, ease: 'none', stagger: 0.1, paused: true },
  );
  created.push(
    ScrollTrigger.create({
      trigger: el,
      start: T.text.keyFact.start,
      end: T.text.keyFact.end,
      scrub: T.text.keyFact.scrub,
      animation: tween,
      onLeave: () => {
        tween.progress(1);
      },
    }),
  );
}

/**
 * Вход героя: имя пословно из-под маски, плашка поднимается, статичные
 * выноски проявляются. fromPreloader — фото «садится» (scale 1,06 → 1).
 */
export function heroIntro(fromPreloader: boolean): gsap.core.Timeline {
  const html = document.documentElement;
  const name = document.querySelector<HTMLElement>('[data-reveal="name"]');
  const plate = document.querySelector<HTMLElement>('[data-reveal="plate"]');
  const calloutsBox = document.querySelector<HTMLElement>('[data-callouts]');
  // CSS-страховка (main.css, failsafe-show) уже показала имя и плашку при медленной
  // загрузке — не гасить их второй раз (QA П3-2): вход героя пропускается.
  const shownByFailsafe =
    !html.classList.contains('intro-ready') &&
    name !== null &&
    getComputedStyle(name).opacity === '1';
  const tl = gsap.timeline({
    onComplete: () => {
      html.classList.add('intro-done');
      // Плашка героя на месте: сцена может перемерить зоны (src/lib/scene-bridge.ts).
      document.dispatchEvent(new Event('hero:intro-done'));
    },
  });
  html.classList.add('intro-ready');
  if (shownByFailsafe) {
    tl.call(() => undefined, [], 0);
    return track(tl) as gsap.core.Timeline;
  }

  if (motion.reduced) {
    const box = html.dataset.scene === 'webgl' ? null : calloutsBox;
    const els = [name, plate, box].filter(Boolean) as HTMLElement[];
    tl.fromTo(els, { opacity: 0 }, { opacity: 1, duration: T.duration.reducedFade, ease: 'none' });
    return tl;
  }
  const imgs = document.querySelectorAll<HTMLElement>('.stage__layer img');
  if (fromPreloader && imgs.length) {
    tl.fromTo(
      imgs,
      { scale: T.preloader.bgReveal.fromScale },
      {
        scale: 1,
        duration: T.preloader.bgReveal.duration,
        ease: 'arrive',
        clearProps: 'transform',
      },
      0,
    );
  }
  if (name) tl.add(nameSpeedTl(name).play(), fromPreloader ? 0.1 : 0);
  if (plate) {
    tl.fromTo(
      plate,
      { opacity: 0, y: px(T.distance.blockRise) },
      {
        opacity: 1,
        y: 0,
        duration: T.blocks.enter.duration * k(),
        ease: 'lift',
        clearProps: 'transform',
      },
      '<0.18',
    );
    plate.querySelectorAll<HTMLElement>('.hero__role, .hero__lead').forEach((p, i) => {
      tl.add(paragraphTl(p).play(), `<${i ? 0.08 : 0.1}`);
    });
  }
  // Со сценой список ждёт чипов (src/ui/callouts.ts); статичная плашка — только без сцены.
  if (
    calloutsBox &&
    !calloutsBox.classList.contains('is-anchored') &&
    html.dataset.scene !== 'webgl'
  ) {
    tl.fromTo(
      calloutsBox,
      { opacity: 0 },
      { opacity: 1, duration: T.duration.short, ease: 'lift' },
      '<0.2',
    );
  }
  return track(tl) as gsap.core.Timeline;
}

/** Довести всё начатое до конца и вернуть обычный текст (перед сменой языка). */
export function finishReveals(): void {
  intros.forEach((a) => a.progress(1));
  intros.clear();
  splits.forEach((s) => s.revert());
  splits.clear();
}

/** Снять все триггеры (смена режима движения) — состояние элементов конечное. */
export function killScrollReveals(): void {
  stopWatching();
  finishReveals();
  created.forEach((st) => {
    st.animation?.progress(1);
    st.kill();
  });
  created = [];
  gsap.set('.sheet__paper', { clearProps: 'transform' });
  document.querySelectorAll('[data-reveal-item]').forEach((el) => el.classList.add('is-drawn'));
  gsap.set('[data-reveal-item], [data-reveal="block"], [data-reveal="heading"], main .lead', {
    clearProps: 'opacity,transform,visibility',
  });
}
