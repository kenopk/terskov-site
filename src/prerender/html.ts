/**
 * Мини-шаблонизатор без зависимостей: tagged template с автоэкранированием.
 * Значения экранируются; вложенные html`` и raw() вставляются как есть.
 */
const SAFE = Symbol('safe-html');

export interface SafeHtml {
  readonly [SAFE]: true;
  readonly value: string;
}

export const raw = (value: string): SafeHtml => ({ [SAFE]: true, value });

const isSafe = (v: unknown): v is SafeHtml =>
  typeof v === 'object' && v !== null && SAFE in (v as object);

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

type Value = SafeHtml | string | number | boolean | null | undefined | Value[];

function render(v: Value): string {
  if (v === null || v === undefined || v === false || v === true) return '';
  if (Array.isArray(v)) return v.map(render).join('');
  if (isSafe(v)) return v.value;
  return escapeHtml(String(v));
}

export function html(strings: TemplateStringsArray, ...values: Value[]): SafeHtml {
  let out = strings[0] ?? '';
  values.forEach((v, i) => {
    out += render(v) + (strings[i + 1] ?? '');
  });
  return raw(out);
}

/** JSON для <script type="application/json">: экранирует «<», чтобы не закрыть тег. */
export function jsonScript(data: unknown): SafeHtml {
  return raw(JSON.stringify(data).replace(/</g, '\\u003c'));
}
