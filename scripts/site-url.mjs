// @ts-check
/**
 * Базовый адрес сайта. Порядок (первое заданное выигрывает):
 *   1) CUSTOM_DOMAIN=terskovalexanderilich.com npm run build  — свой домен (переменная окружения);
 *   2) content/site.json → "domain": "terskovalexanderilich.com" — свой домен (в репозитории);
 *   3) SITE_URL=https://kenopk.github.io/my-repo/ npm run build — любой адрес;
 *      в GitHub Actions SITE_URL берётся из actions/configure-pages (base_url);
 *   4) DEFAULT_SITE_URL — GitHub Pages проекта kenopk/terskov-site.
 * При своём домене SITE_URL = https://<домен>/ (canonical, hreflang, sitemap, OG),
 * base = «/», а сборка кладёт dist/CNAME с именем домена.
 * CUSTOM_DOMAIN=none (или off) отключает домен из site.json для одной сборки.
 * Домен по умолчанию не задан (site.json → "domain": null): он ещё не куплен.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DEFAULT_SITE_URL = 'https://kenopk.github.io/terskov-site/';

/** Имя хоста без протокола, пути и порта: латиница, цифры, дефис, точки; минимум одна точка. */
export const DOMAIN_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const SITE_JSON = fileURLToPath(new URL('../content/site.json', import.meta.url));

/** domain из content/site.json; null — не задан или файл не читается (ошибки схемы ловит validate). */
function domainFromSiteJson() {
  try {
    const d = JSON.parse(readFileSync(SITE_JSON, 'utf8')).domain;
    return typeof d === 'string' && d.trim() ? d.trim() : null;
  } catch {
    return null;
  }
}

/**
 * @param {string} raw
 * @param {string} from
 */
function checkDomain(raw, from) {
  const d = raw.trim().toLowerCase();
  if (!DOMAIN_RE.test(d)) {
    throw new Error(
      `${from}="${raw}" — нужен домен без https:// и пути, например terskovalexanderilich.com`,
    );
  }
  return d;
}

/** @returns {{ siteUrl: string, basePath: string, domain: string | null }} */
export function resolveSite(env = process.env) {
  const envDomain = (env.CUSTOM_DOMAIN ?? '').trim();
  const disabled = /^(none|off)$/i.test(envDomain);
  const jsonDomain = disabled ? null : domainFromSiteJson();
  const domain =
    envDomain && !disabled
      ? checkDomain(envDomain, 'CUSTOM_DOMAIN')
      : jsonDomain
        ? checkDomain(jsonDomain, 'content/site.json → domain')
        : null;
  if (domain) return { siteUrl: `https://${domain}/`, basePath: '/', domain };

  const raw = (env.SITE_URL || DEFAULT_SITE_URL).trim();
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`SITE_URL="${raw}" — не адрес. Пример: https://kenopk.github.io/repo/`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`SITE_URL="${raw}" — нужен http(s)://`);
  }
  url.search = '';
  url.hash = '';
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return { siteUrl: url.href, basePath: url.pathname, domain: null };
}
