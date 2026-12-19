// @ts-check
/**
 * Файлы из assets/, на которые ссылается контент (фон, favicon, OG-картинка),
 * копируются в dist/media/ с хэшем в имени — для долгого кэша.
 * Документы (PDF-резюме) — в dist/files/ под своим именем: адрес стабилен, им
 * можно делиться, новая версия файла заменяет старую по тому же адресу.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';

/** Возвращает пути ОТ КОРНЯ САЙТА («media/x-1a2b3c4d.webp»); base добавляет пререндер. */
export function createMediaRegistry() {
  /** @type {Map<string, string>} repoPath → путь в dist (media/… или files/…) */
  const files = new Map();
  /** Документы со стабильным именем: расширения → без хэша, в dist/files/. */
  const STABLE = new Set(['.pdf']);
  return {
    /** @param {string} repoPath */
    url(repoPath) {
      if (!existsSync(repoPath)) {
        throw Object.assign(
          new Error(`Ошибки в контенте:\n  ✗ файл ${repoPath} не найден (ссылка из content/)`),
          {
            problems: [repoPath],
          },
        );
      }
      let name = files.get(repoPath);
      if (!name) {
        const ext = extname(repoPath).toLowerCase();
        if (STABLE.has(ext)) {
          name = `files/${basename(repoPath)}`;
          for (const [other, n] of files)
            if (n === name)
              throw new Error(
                `Ошибки в контенте:\n  ✗ ${repoPath} и ${other}: одно имя в dist/${n}`,
              );
        } else {
          const hash = createHash('sha256')
            .update(readFileSync(repoPath))
            .digest('hex')
            .slice(0, 8);
          name = `media/${basename(repoPath, extname(repoPath))}-${hash}${extname(repoPath)}`;
        }
        files.set(repoPath, name);
      }
      return name;
    },
    /** @param {string} outDir */
    copyTo(outDir) {
      mkdirSync(join(outDir, 'media'), { recursive: true });
      for (const [src, name] of files) {
        const target = join(outDir, name);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(src, target);
      }
      return files.size;
    },
  };
}
