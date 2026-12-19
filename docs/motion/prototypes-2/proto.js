/* eslint-disable */
/* Общий код прототипов движения v2 (docs/motion/system-v2.md).
   Кривые и числа — копия motion-tokens.json v0.4 (на сайте читаются из файла токенов).
   Режимы full/soft и подсказка — §3: выбор пользователя главнее системной настройки. */
(function () {
  gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);
  const curves = {
    lift: 'M0,0 C0.2,0.86 0.26,1 1,1', glide: 'M0,0 C0.52,0.02 0.18,1 1,1', arrive: 'M0,0 C0.12,0.72 0.18,1 1,1',
    settle: 'M0,0 C0.3,1.32 0.44,1 1,1', draw: 'M0,0 C0.62,0.04 0.26,1 1,1', fold: 'M0,0 C0.64,0 0.78,0.2 1,1',
    tap: 'M0,0 C0.25,0.75 0.3,1 1,1', drift: 'M0,0 C0.42,0.04 0.58,0.96 1,1',
    thrust: 'M0,0 C0.12,0.92 0.16,1 1,1', scan: 'M0,0 C0.45,0.05 0.55,0.95 1,1', roll: 'M0,0 C0.7,0 0.18,1 1,1', lens: 'M0,0 C0.3,0.86 0.32,1 1,1',
  };
  for (const [n, d] of Object.entries(curves)) CustomEase.create(n, d);

  const KEY = 'proto.motion', HINT = 'proto.motionHint';
  const sysMq = matchMedia('(prefers-reduced-motion: reduce)');
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
  const listeners = new Set();
  function resolve() {
    const q = new URLSearchParams(location.search).get('motion');
    if (q === 'full' || q === 'soft') return { mode: q, bySystem: false };
    const c = get(KEY);
    const choice = c === 'paused' ? 'soft' : c;
    return { mode: choice || (sysMq.matches ? 'soft' : 'full'), bySystem: !choice && sysMq.matches };
  }
  let state = resolve();
  document.documentElement.dataset.motion = state.mode;
  if (!document.documentElement.dataset.bg) document.documentElement.dataset.bg = get('proto.bg') || 'a';

  const P = (window.P = {
    get mode() { return state.mode; },
    get soft() { return state.mode === 'soft'; },
    fine: matchMedia('(pointer: fine)').matches,
    setMode(m, user = true) {
      if (user) set(KEY, m);
      state = { mode: m, bySystem: false };
      document.documentElement.dataset.motion = m;
      syncBar(); listeners.forEach((f) => f(m));
    },
    onMode(f) { listeners.add(f); },
    setBg(b) { document.documentElement.dataset.bg = b; set('proto.bg', b); syncBar(); },
  });
  sysMq.addEventListener('change', () => { if (!get(KEY)) P.setMode(sysMq.matches ? 'soft' : 'full', false); });

  /* Панель: Анимации (полные/мягкие), фон А/Б, повтор */
  function syncBar() {
    document.querySelectorAll('[data-set-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.setMode === state.mode)));
    document.querySelectorAll('[data-set-bg]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.setBg === document.documentElement.dataset.bg)));
  }
  document.addEventListener('click', (e) => {
    const m = e.target.closest('[data-set-mode]'); if (m) P.setMode(m.dataset.setMode);
    const b = e.target.closest('[data-set-bg]'); if (b) P.setBg(b.dataset.setBg);
  });
  window.addEventListener('DOMContentLoaded', () => {
    syncBar();
    const hint = document.querySelector('.hint');
    if (hint && state.bySystem && get(HINT) !== 'seen') {
      setTimeout(() => { hint.classList.add('is-on'); gsap.fromTo(hint, { opacity: 0 }, { opacity: 1, duration: 0.3 }); }, 1200);
      const close = () => { hint.classList.remove('is-on'); set(HINT, 'seen'); };
      hint.querySelector('[data-hint-full]').addEventListener('click', () => { close(); P.setMode('full'); });
      hint.querySelector('.x').addEventListener('click', close);
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    }
  });

  const splits = new Set();
  const mk = (el, o) => { const sp = SplitText.create(el, o); splits.add(sp); return sp; };
  P.revertAll = () => { splits.forEach((sp) => sp.revert()); splits.clear(); document.querySelectorAll('.scan-line').forEach((n) => n.remove()); };

  /* Одометр (S8): колонки 0–9 ×2, катятся кривой roll; в мягком режиме — сразу итог */
  P.odometer = function (el, digits) {
    el.classList.add('odo'); el.innerHTML = '';
    const cols = [];
    for (let i = 0; i < digits; i++) {
      const c = document.createElement('span'); c.className = 'odo__col';
      c.innerHTML = Array.from({ length: 20 }, (_, k) => `<span>${k % 10}</span>`).join('');
      el.appendChild(c); cols.push(c);
    }
    el.setAttribute('aria-hidden', 'true');
    let cur = 0;
    return {
      to(value, opts = {}) {
        const s = String(value).padStart(digits, '0');
        const dur = opts.duration ?? 1.1;
        cols.forEach((c, i) => {
          const d = +s[i];
          const target = (opts.fullTurn ? 10 : 0) + d;
          if (P.soft || opts.instant) { gsap.set(c, { yPercent: -(d / 20) * 100 }); return; }
          gsap.fromTo(c, { yPercent: -((+String(cur).padStart(digits, '0')[i]) / 20) * 100 },
            { yPercent: -(target / 20) * 100, duration: dur, ease: 'roll', delay: (digits - 1 - i) * 0.06 });
        });
        cur = value;
      },
    };
  };

  /* Скан-проявление (S6): строки под маской, линия идёт слева направо */
  P.scanReveal = function (el, opts = {}) {
    const split = mk(el, { type: 'lines', linesClass: 'ln', aria: 'auto' });
    const tl = gsap.timeline({ onComplete: () => { if (opts.revert !== false) { split.revert(); splits.delete(split); } } });
    split.lines.forEach((ln, i) => {
      const at = i * (opts.stagger ?? 0.12);
      const dur = opts.duration ?? 0.7;
      if (P.soft) {
        tl.fromTo(ln, { '--p': '112%', opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.3, ease: 'lift' }, at * 0.5);
        return;
      }
      const line = document.createElement('i'); line.className = 'scan-line'; ln.appendChild(line);
      tl.fromTo(ln, { '--p': '0%' }, { '--p': '112%', duration: dur, ease: 'scan' }, at)
        .fromTo(ln, { y: '0.35em' }, { y: 0, duration: dur * 1.2, ease: 'thrust' }, at)
        .fromTo(line, { left: '0%', opacity: 1 }, { left: '100%', duration: dur * 0.9, ease: 'scan' }, at)
        .to(line, { opacity: 0, duration: 0.15, onComplete: () => line.remove() }, at + dur * 0.9);
    });
    return tl;
  };

  /* Имя «на скорости» (S2) */
  P.nameSpeed = function (el, streakEl) {
    const split = mk(el, { type: 'chars', aria: 'auto' });
    const tl = gsap.timeline({ onComplete: () => { split.revert(); splits.delete(split); } });
    if (P.soft) {
      tl.fromTo(el, { opacity: 0, x: 8 }, { opacity: 1, x: 0, duration: 0.4, ease: 'lift' });
      return tl;
    }
    const each = Math.min(0.018, 0.45 / split.chars.length);
    tl.fromTo(split.chars, { x: '22vw', skewX: -14, scaleX: 1.35, opacity: 0, transformOrigin: '0% 100%' },
      { x: 0, skewX: 0, scaleX: 1, opacity: 1, duration: 0.9, ease: 'thrust', stagger: { each, from: 'end' } }, 0);
    if (streakEl) tl.fromTo(streakEl, { xPercent: 120 }, { xPercent: -20, duration: 1.1, ease: 'scan' }, 0.05)
      .fromTo(streakEl, { opacity: 0 }, { keyframes: { opacity: [0, 0.9, 0.9, 0] }, duration: 1.1, ease: 'none' }, 0.05);
    tl.fromTo(el, { letterSpacing: '-0.02em' }, { letterSpacing: '0em', duration: 0.25, ease: 'lift' }, 0.8);
    return tl;
  };

  /* Стекло (S5): конденсация + блик + наклон + кромка за курсором */
  P.glassEnter = function (plate) {
    const bg = plate.querySelector('.glass__bg'), draw = plate.querySelector('.glass__edge-draw'), edge = plate.querySelector('.glass__edge');
    const tl = gsap.timeline();
    if (P.soft) { tl.fromTo(plate, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.3, ease: 'lift' }); return tl; }
    tl.fromTo(plate, { clipPath: 'inset(6% 6% 6% 6% round 22px)', opacity: 0 }, { clipPath: 'inset(0% 0% 0% 0% round 22px)', opacity: 1, duration: 0.9, ease: 'thrust' }, 0);
    if (draw) tl.fromTo(draw, { '--ed': '0deg', opacity: 1 }, { '--ed': '360deg', duration: 0.9, ease: 'draw' }, 0.05).to(draw, { opacity: 0, duration: 0.4 }, '>-0.1');
    if (edge) tl.fromTo(edge, { opacity: 0 }, { opacity: 1, duration: 0.5 }, 0.7);
    return tl;
  };
  P.glassPointer = function (plate, opts = {}) {
    if (!P.fine) return;
    const glare = plate.querySelector('.glass__glare'), edge = plate.querySelector('.glass__edge');
    const gx = (v) => gsap.to(glare, { '--gx': v, duration: 0.5, ease: 'tap', overwrite: 'auto' }), gy = (v) => gsap.to(glare, { '--gy': v, duration: 0.5, ease: 'tap', overwrite: 'auto' });
    const rx = gsap.quickTo(plate, 'rotationX', { duration: 0.6, ease: 'tap' }), ry = gsap.quickTo(plate, 'rotationY', { duration: 0.6, ease: 'tap' });
    const bright = () => (document.documentElement.dataset.bg === 'b' ? 0.1 : 0.14);
    gsap.set(plate, { transformPerspective: 1400 });
    plate.addEventListener('pointerenter', () => { if (!P.soft) gsap.to(glare, { '--go': bright(), duration: 0.3 }); });
    plate.addEventListener('pointermove', (e) => {
      if (P.soft) return;
      const r = plate.getBoundingClientRect(); const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
      gx(u * 100); gy(v * 100);
      if (opts.tilt !== false) { ry((u - 0.5) * 2 * 2.5); rx(-(v - 0.5) * 2 * 2.5); }
      if (edge) gsap.to(edge, { '--ea': (Math.atan2(v - 0.5, u - 0.5) * 180) / Math.PI + 90 - 35 + 'deg', duration: 0.3, ease: 'tap', overwrite: 'auto' });
    });
    plate.addEventListener('pointerleave', () => {
      gsap.to(glare, { '--go': P.soft ? 0.06 : 0, duration: 0.5 });
      gsap.to(plate, { rotationX: 0, rotationY: 0, duration: 0.8, ease: 'settle', overwrite: 'auto' });
    });
  };

  /* Прицел курсора и магнит (S9) */
  P.cursor = function () {
    if (!P.fine) return;
    const ring = document.createElement('div'); ring.className = 'ring'; document.body.appendChild(ring);
    const xTo = gsap.quickTo(ring, 'x', { duration: 0.2, ease: 'tap' }), yTo = gsap.quickTo(ring, 'y', { duration: 0.2, ease: 'tap' });
    let locked = null;
    window.addEventListener('pointermove', (e) => {
      if (P.soft) return;
      const t = e.target.closest('[data-magnetic]');
      const overText = !t && e.target.closest('p, h1, h2, h3, li, .ln');
      gsap.to(ring, { opacity: overText ? 0 : 1, duration: 0.2, overwrite: 'auto' });
      if (t) {
        const r = t.getBoundingClientRect();
        if (locked !== t) { locked = t; gsap.to(ring, { width: r.width + 10, height: r.height + 10, marginLeft: -(r.width + 10) / 2, marginTop: -(r.height + 10) / 2, borderRadius: getComputedStyle(t).borderRadius || 999, duration: 0.35, ease: 'thrust' }); }
        xTo(r.left + r.width / 2); yTo(r.top + r.height / 2);
        const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
        gsap.to(t, { x: gsap.utils.clamp(-1, 1, dx) * 8, y: gsap.utils.clamp(-1, 1, dy) * 8, duration: 0.35, ease: 'tap', overwrite: 'auto' });
        const inner = t.querySelector('[data-magnetic-inner]');
        if (inner) gsap.to(inner, { x: gsap.utils.clamp(-1, 1, dx) * 1.6, y: gsap.utils.clamp(-1, 1, dy) * 1.6, duration: 0.35, ease: 'tap', overwrite: 'auto' });
      } else {
        if (locked) { gsap.to(locked, { x: 0, y: 0, duration: 0.6, ease: 'settle' }); const inner = locked.querySelector('[data-magnetic-inner]'); if (inner) gsap.to(inner, { x: 0, y: 0, duration: 0.6, ease: 'settle' });
          locked = null; gsap.to(ring, { width: 28, height: 28, marginLeft: -14, marginTop: -14, borderRadius: 999, duration: 0.35, ease: 'thrust' }); }
        xTo(e.clientX); yTo(e.clientY);
      }
    });
  };

  /* Поток воздуха на фоне (S3/S7): нити, скорость ∝ прокрутке */
  P.flow = function (root, n = 14) {
    const box = root.querySelector('.atmo__flow'); if (!box) return;
    const items = [];
    for (let i = 0; i < n; i++) { const s = document.createElement('i'); s.style.top = 8 + Math.random() * 80 + 'vh'; box.appendChild(s); items.push({ el: s, x: Math.random() * 140 - 20, v: 0.04 + Math.random() * 0.08 }); }
    let boost = 0;
    ScrollTrigger.create({ onUpdate: (st) => { boost = Math.min(6, Math.abs(st.getVelocity()) / 400); } });
    gsap.ticker.add(() => {
      const base = parseFloat(getComputedStyle(root).getPropertyValue('--flow')) || 0.5;
      boost *= 0.94;
      items.forEach((it) => {
        if (P.soft) { it.el.style.opacity = 0; return; }
        it.x -= it.v * (base * 2 + boost * 3);
        if (it.x < -25) it.x = 120;
        it.el.style.transform = `translateX(${it.x}vw) scaleX(${1 + boost * 0.6})`;
        it.el.style.opacity = String(Math.min(0.7, 0.18 + base * 0.3 + boost * 0.12));
      });
    });
  };
})();
