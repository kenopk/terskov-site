/**
 * Человекочитаемые ошибки контента: «файл → поле: что не так».
 */
import { z } from 'zod';

z.config(z.locales.ru());

export class ContentError extends Error {
  override name = 'ContentError';
  constructor(public readonly problems: string[]) {
    super(`Ошибки в контенте (${problems.length}):\n` + problems.map((p) => `  ✗ ${p}`).join('\n'));
  }
}

function fieldPath(path: readonly PropertyKey[]): string {
  if (path.length === 0) return '(весь файл)';
  return path
    .map((p, i) => (typeof p === 'number' ? `[${p}]` : i === 0 ? String(p) : `.${String(p)}`))
    .join('');
}

function preview(value: unknown): string {
  const s = JSON.stringify(value);
  if (s === undefined) return 'нет значения';
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

function describe(issue: z.core.$ZodIssue): string {
  const input = (issue as { input?: unknown }).input;
  if (input === undefined && issue.code !== 'unrecognized_keys' && issue.code !== 'custom') {
    return 'поле обязательно, но его нет';
  }
  switch (issue.code) {
    case 'unrecognized_keys':
      return `лишние поля: ${issue.keys.join(', ')} (поля с опечаткой или не из схемы)`;
    case 'invalid_type':
      return `${issue.message}; сейчас: ${preview(input)}`;
    case 'too_big':
      if (issue.origin === 'string' && typeof input === 'string') {
        return `${issue.message}; сейчас ${input.length}`;
      }
      return issue.message;
    default:
      return input === undefined ? issue.message : `${issue.message}; сейчас: ${preview(input)}`;
  }
}

/** Проверяет `data` схемой; ошибки складывает в `problems` с именем файла. */
export function check<S extends z.ZodType>(
  schema: S,
  data: unknown,
  file: string,
  problems: string[],
): z.infer<S> | undefined {
  const res = schema.safeParse(data, { reportInput: true });
  if (res.success) return res.data;
  for (const issue of res.error.issues) {
    problems.push(`${file} → ${fieldPath(issue.path)}: ${describe(issue)}`);
  }
  return undefined;
}
