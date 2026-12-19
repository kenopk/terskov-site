/**
 * Какие файлы из assets/ нужны сайту: фон (все версии слоёв), favicon,
 * OG-картинка, PDF-резюме, обложки проектов. Общий список для сборки
 * и для `npm run validate` (проверка «файл существует»).
 */
import type { Content } from './load';
import type { SiteData } from './schema';

export { loadContent } from './load';

type Layer = SiteData['background']['layers']['sky'];

export interface PhotoSource {
  format: Layer['formats'][number];
  width: number;
  path: string;
}

/** Набор версий фото: основной (16:9) или портретный (site.json → background.portrait). */
export interface PhotoSet {
  intrinsic: { width: number; height: number };
  widths: number[];
}

/**
 * Все версии слоя: по формату и ширине (не шире intrinsic — не растягиваем).
 * set — набор версий; по умолчанию основной (site.json → background).
 */
export function layerSources(
  site: SiteData,
  layer: Layer,
  set: PhotoSet = site.background,
): PhotoSource[] {
  const widths = set.widths.filter((w) => w <= set.intrinsic.width);
  return layer.formats.flatMap((format) =>
    widths.map((width) => ({
      format,
      width,
      path: layer.pattern.replace('{w}', String(width)).replace('{ext}', format),
    })),
  );
}

export interface MediaRef {
  file: string;
  field: string;
  path: string;
}

export function referencedFiles(c: Content): MediaRef[] {
  const site = c.site;
  const out: MediaRef[] = [];
  for (const [name, layer] of Object.entries(site.background.layers)) {
    for (const s of layerSources(site, layer))
      out.push({ file: 'content/site.json', field: `background.layers.${name}`, path: s.path });
  }
  const portrait = site.background.portrait;
  if (portrait)
    for (const [name, layer] of Object.entries(portrait.layers))
      for (const s of layerSources(site, layer, portrait))
        out.push({
          file: 'content/site.json',
          field: `background.portrait.layers.${name}`,
          path: s.path,
        });
  if (site.meta.favicon)
    out.push({ file: 'content/site.json', field: 'meta.favicon', path: site.meta.favicon });
  if (site.meta.ogImage)
    out.push({ file: 'content/site.json', field: 'meta.ogImage', path: site.meta.ogImage });
  if (site.resume) {
    out.push({ file: 'content/site.json', field: 'resume.ru', path: site.resume.ru });
    out.push({ file: 'content/site.json', field: 'resume.en', path: site.resume.en });
  }
  for (const p of c.projects) {
    if (p.cover) out.push({ file: p.file, field: 'cover', path: p.cover });
    const ch = p.chapter;
    if (!ch) continue;
    out.push({ file: p.file, field: 'showcase.model', path: ch.model });
    out.push({ file: p.file, field: 'showcase.poster.assembled', path: ch.poster.assembled });
    if (ch.poster.exploded)
      out.push({ file: p.file, field: 'showcase.poster.exploded', path: ch.poster.exploded });
  }
  return out;
}
