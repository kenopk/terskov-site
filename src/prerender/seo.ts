import { escapeHtml } from './html';
import { absolute, LANGS, PAGES, type Urls } from './routes';

export function renderSitemap(u: Urls): string {
  const urls = PAGES.flatMap((page) =>
    LANGS.map((lang) => {
      const alts = LANGS.map(
        (l) =>
          `    <xhtml:link rel="alternate" hreflang="${l}" href="${escapeHtml(absolute(u, l, page))}"/>`,
      ).join('\n');
      return `  <url>\n    <loc>${escapeHtml(absolute(u, lang, page))}</loc>\n${alts}\n    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeHtml(u.siteUrl)}"/>\n  </url>`;
    }),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`;
}

/**
 * robots.txt. На GitHub Pages проектного сайта (/repo/) поисковики читают
 * robots.txt только с корня домена, поэтому файл здесь полезен лишь для
 * пользовательского сайта или своего домена; sitemap всё равно указываем.
 */
export function renderRobots(u: Urls): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${u.siteUrl}sitemap.xml\n`;
}
