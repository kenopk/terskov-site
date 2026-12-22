import type { Ctx } from '../context';
import type { I18nText, SiteData } from '../../content/schema';
import {
  chainGeometry,
  formatDuration,
  monthKey,
  tickLabel,
  type DurationWords,
  type MonthKey,
} from '../../lib/chain';

type Item = SiteData['sections']['experience']['items'][number];

/** Слова длительности и названия месяцев обоих языков из ui.json → experience. */
export function chainWords(ctx: Ctx) {
  const X = ctx.content.ui.experience;
  const words = (l: 'ru' | 'en'): DurationWords => ({
    years: [X.years1[l], X.years2[l], X.years5[l]],
    months: X.months[l],
  });
  return {
    ru: { words: words('ru'), monthNames: X.monthNames.ru.split(',') },
    en: { words: words('en'), monthNames: X.monthNames.en.split(',') },
  };
}

export interface ChainModel {
  start: MonthKey;
  end: MonthKey;
  ticks: { month: MonthKey; x: number; kind: string; label: I18nText }[];
  spans: {
    a: number;
    b: number;
    open: boolean;
    from: MonthKey;
    title: I18nText;
    length: I18nText;
  }[];
}

/**
 * Цепь на дату сборки: подписи засечек и длительностей парами ru/en. Клиент
 * пересчитывает «сейчас» по своим часам (src/ui/experience.ts).
 */
export function chainModel(ctx: Ctx, items: readonly Item[], now: Date): ChainModel {
  const sorted = [...items].sort((a, b) => a.start.localeCompare(b.start));
  const g = chainGeometry(sorted, monthKey(now));
  const w = chainWords(ctx);
  // Над размером — короткое название должности (первое слово: «Техник», «Заведующий»).
  const short = (p: I18nText): I18nText => ({
    ru: p.ru.split(/[\s,]/)[0] ?? p.ru,
    en: p.en.split(/\s+of\s+|,/)[0] ?? p.en,
  });
  return {
    start: g.start,
    end: g.end,
    ticks: g.ticks.map((t) => ({
      ...t,
      label: { ru: tickLabel(t, w.ru.monthNames), en: tickLabel(t, w.en.monthNames) },
    })),
    spans: g.spans.map((s, i) => {
      const item = sorted[i]!;
      return {
        a: s.a,
        b: s.b,
        open: s.open,
        from: s.from,
        title: short(item.position),
        length: {
          ru: formatDuration(s.months, w.ru.words),
          en: formatDuration(s.months, w.en.words),
        },
      };
    }),
  };
}
