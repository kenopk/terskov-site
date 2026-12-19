/**
 * Индекс проектов: строка-индикатор внизу листа (описание строки под
 * указателем или фокусом, docs/ux/structure.md §4) и раскрывающиеся
 * списки ссылок (aria-expanded, один открыт за раз, Esc закрывает и
 * возвращает фокус на кнопку). Без JS списки раскрыты, описание — в строке.
 */
export function initProjectIndex(): void {
  document.querySelectorAll<HTMLElement>('[data-pindex]').forEach(initOne);
}

function initOne(root: HTMLElement): void {
  const indicator = root.querySelector<HTMLElement>('[data-pindex-indicator]');
  const rows = Array.from(root.querySelectorAll<HTMLElement>('.prow'));
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.prow--group .prow__hit'));

  // Списки ссылок: по умолчанию свёрнуты (с JS).
  const setOpen = (btn: HTMLButtonElement, open: boolean) => {
    btn.setAttribute('aria-expanded', String(open));
    btn.closest('.prow')?.classList.toggle('is-open', open);
  };
  buttons.forEach((btn) => {
    setOpen(btn, false);
    btn.addEventListener('click', () => {
      const open = btn.getAttribute('aria-expanded') !== 'true';
      buttons.forEach((b) => b !== btn && setOpen(b, false));
      setOpen(btn, open);
    });
  });
  root.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    const row = (ev.target as Element).closest<HTMLElement>('.prow.is-open');
    const btn = row?.querySelector<HTMLButtonElement>('.prow__hit');
    if (!btn) return;
    setOpen(btn, false);
    btn.focus();
    ev.stopPropagation();
  });

  // Строка-индикатор: одно место для описания (раскладка не прыгает).
  if (!indicator) return;
  root.classList.add('has-indicator');
  let current: HTMLElement | null = null;
  const show = (row: HTMLElement | null) => {
    if (row === current) return;
    current = row;
    const text = row?.querySelector('.prow__summary')?.textContent?.trim() ?? '';
    indicator.classList.remove('is-on');
    // перезапуск перехода: новое описание поднимается на место
    void indicator.offsetWidth;
    indicator.textContent = text;
    if (text) indicator.classList.add('is-on');
  };
  rows.forEach((row) => {
    row.addEventListener('pointerenter', (e) => {
      if ((e as PointerEvent).pointerType === 'mouse' || (e as PointerEvent).pointerType === 'pen')
        show(row);
    });
    row.addEventListener('focusin', () => show(row));
  });
  root.addEventListener('pointerleave', () => show(null));
  root.addEventListener('focusout', (e) => {
    if (!root.contains(e.relatedTarget as Node | null)) show(null);
  });
}
