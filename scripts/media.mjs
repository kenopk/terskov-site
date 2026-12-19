// @ts-check
/**
 * Файлы из assets/, на которые ссылается контент (фон, favicon, OG-картинка),
 * копируются в dist/media/ с хэшем в имени — для долгого кэша.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

/** Возвращает пути ОТ КОРНЯ САЙТА («media/x-1a2b3c4d.webp»); base добавляет пререндер. */
export function createMediaRegistry() {
  /** @type {Map<string, string>} repoPath → имя в dist/media */
  const files = new Map();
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
        const hash = createHash('sha256').update(readFileSync(repoPath)).digest('hex').slice(0, 8);
        const ext = extname(repoPath);
        name = `${basename(repoPath, ext)}-${hash}${ext}`;
        files.set(repoPath, name);
      }
      return `media/${name}`;
    },
    /** @param {string} outDir */
    copyTo(outDir) {
      const dir = join(outDir, 'media');
      mkdirSync(dir, { recursive: true });
      for (const [src, name] of files) copyFileSync(src, join(dir, name));
      return files.size;
    },
  };
}
