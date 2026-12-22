/**
 * Меню на узком экране (QA П2-4). Разметка — popover (layout.ts → menu): кнопка
 * с popovertarget открывает его и без JS. Здесь: aria-expanded у кнопки, закрытие
 * после выбора пункта (переход по якорю виден сразу), запасной путь для
 * браузеров без Popover API (класс is-open + Esc).
 */
export function initMenu(): void {
  const menu = document.querySelector<HTMLElement>('[data-menu]');
  const open = document.querySelector<HTMLButtonElement>('[data-menu-open]');
  if (!menu || !open) return;
  const native = typeof menu.showPopover === 'function';

  const isOpen = () =>
    native ? menu.matches(':popover-open') : menu.classList.contains('is-open');
  const sync = () => open.setAttribute('aria-expanded', String(isOpen()));
  const hide = () => {
    if (native) {
      if (isOpen()) menu.hidePopover();
    } else menu.classList.remove('is-open');
    sync();
  };

  if (native) {
    menu.addEventListener('toggle', (e) => {
      sync();
      // Фокус — на первый пункт при открытии (popover сам не переносит фокус).
      if ((e as ToggleEvent).newState === 'open')
        menu
          .querySelector<HTMLElement>('.menu__link, .menu__chapter')
          ?.focus({ preventScroll: true });
      else open.focus({ preventScroll: true });
    });
  } else {
    // Без Popover API атрибут popovertarget ничего не делает: открываем классом.
    open.addEventListener('click', () => {
      menu.classList.toggle('is-open');
      sync();
    });
    menu.querySelector<HTMLButtonElement>('[data-menu-close]')?.addEventListener('click', hide);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen()) hide();
    });
  }
  // Пункт выбран — меню закрывается, прокрутка к якорю идёт своим путём (smooth.ts).
  menu.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a[href]')) hide();
  });
  sync();
}
