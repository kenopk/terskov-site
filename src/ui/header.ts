/**
 * Шапка-штамп (spec §4): всегда на виду, не прячется. Здесь:
 * - графы «Раздел» и «Лист» (и «Лист N из 5» на телефоне) — лист, в котором
 *   середина окна; считается по прокрутке раз в кадр (не IntersectionObserver
 *   с rootMargin: в cross-origin iframe он игнорируется — QA П2-3);
 * - событие sheet:change { n, id } — высотомеру;
 * - лист-меню «Ещё» (popover): aria-expanded у кнопки, закрытие после выбора пункта.
 */

export const SHEET_EVENT = 'sheet:change';

export interface SheetChange {
  n: number;
  id: string;
}

export function initHeader(): void {
  initMore();
  const sheets = Array.from(document.querySelectorAll<HTMLElement>('[data-sheet-n]'));
  if (!sheets.length) return;
  const names = Array.from(document.querySelectorAll<HTMLElement>('[data-head-name]'));
  const numCells = document.querySelectorAll<HTMLElement>('[data-head-sheet]');
  let current = -1;

  const pick = (): number => {
    // Конец страницы: последний лист (подвал «Контакты») короче половины окна и
    // до середины не доезжает — включаем его по достижении низа (QA-8 П3-2).
    const doc = document.documentElement;
    if (window.scrollY > 0 && window.scrollY >= doc.scrollHeight - window.innerHeight - 4) {
      return sheets.length - 1;
    }
    const mid = window.innerHeight / 2;
    let idx = 0;
    for (let i = 0; i < sheets.length; i++) {
      const r = sheets[i]!.getBoundingClientRect();
      if (r.top <= mid) idx = i;
    }
    return idx;
  };

  const set = (idx: number) => {
    if (idx === current) return;
    current = idx;
    const el = sheets[idx]!;
    const n = Number(el.dataset.sheetN ?? idx + 1);
    // В графе «Раздел» лежат названия всех листов (переводятся вместе со страницей).
    names.forEach((nm, i) => (nm.hidden = i !== idx));
    numCells.forEach((c) => (c.textContent = String(n)));
    document.dispatchEvent(new CustomEvent<SheetChange>(SHEET_EVENT, { detail: { n, id: el.id } }));
  };

  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      set(pick());
    });
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll, { passive: true });
  set(pick());
}

/** «Ещё»: popover открывается без JS (popovertarget); здесь — состояние и закрытие. */
function initMore(): void {
  const menu = document.querySelector<HTMLElement>('[data-more]');
  const btn = document.querySelector<HTMLButtonElement>('[data-more-open]');
  if (!menu || !btn) return;
  const isOpen = () => {
    try {
      return menu.matches(':popover-open');
    } catch {
      return false;
    }
  };
  menu.addEventListener('toggle', () => btn.setAttribute('aria-expanded', String(isOpen())));
  // Выбор пункта: ссылка уводит (лист, PDF, язык) — меню закрывается; кнопки
  // «Тема» и «Движение» оставляют меню открытым, чтобы видеть новое значение.
  menu.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest('a');
    if (!a || !isOpen()) return;
    try {
      menu.hidePopover();
    } catch {
      /* без Popover API меню — обычный блок */
    }
  });
}
