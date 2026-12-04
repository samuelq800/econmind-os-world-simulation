import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const dir = new URL(
  '../../apps/world-web/public/season1-immersive/',
  import.meta.url,
);
const source = (file: string) => readFileSync(new URL(file, dir), 'utf8');
const translations = source('i18n.js');
const atlas = source('countries/countries.js');
const dictionary = JSON.parse(source('locales/dictionary.json')) as Record<
  string,
  string
>;
const phrases = JSON.parse(source('locales/phrases.json')) as Record<
  string,
  string
>;
const englishSource = JSON.parse(
  source('locales/english-source.json'),
) as Record<string, string>;
const rhea = JSON.parse(source('countries/data/70.json')) as {
  facilities: { id: string; record: { name: string } }[];
};

function translate(language: 'en' | 'zh') {
  const body = translations.slice(
    translations.indexOf(' const siteChinese='),
    translations.indexOf(' function apply()'),
  );
  const longestFirst = (data: Record<string, string>) =>
    Object.entries(data)
      .filter(([key]) => key.length > 1)
      .sort((a, b) => b[0].length - a[0].length);
  return runInNewContext(body + '\ntranslate', {
    language,
    dictionary,
    entries: longestFirst(phrases),
    englishSource,
    englishEntries: longestFirst(englishSource),
  }) as (input: string) => string;
}

describe('Rhea player preview display labels', () => {
  it('localizes site labels without altering the opening fixture or stable site ID', () => {
    const grain = rhea.facilities.find(({ id }) => id === 'OPEN-70-GRAIN')!;
    expect(grain.record.name).toBe('GRAIN区域生产群');
    expect(translate('en')(grain.record.name)).toBe('Grain production cluster');
    expect(translate('zh')(grain.record.name)).toBe('谷物区域生产集群');
    expect(translate('en')(grain.id)).toBe('OPEN-70-GRAIN');
    expect(translate('zh')(grain.id)).toBe('OPEN-70-GRAIN');
  });

  it('uses complete English site and resource counts, including the singular', () => {
    expect(translate('en')('14 处设施 · 1 处资源')).toBe(
      '14 sites · 1 resource',
    );
    expect(translate('en')('1 处设施 · 2 处资源')).toBe('1 site · 2 resources');
    expect(translate('zh')('14 处设施 · 1 处资源')).toBe(
      '14 处设施 · 1 处资源',
    );
  });

  it('only raises thumbnail priority for a single explicitly filtered country', () => {
    const run = (search: string) => {
      const card = { loading: 'lazy', fetchPriority: 'auto' };
      const grid = { innerHTML: '' };
      const body = atlas.slice(
        atlas.indexOf('function fillAtlas(){'),
        atlas.indexOf("document.addEventListener('click'"),
      );
      runInNewContext(body + '\nfillAtlas()', {
        countries: [
          {
            id: 'visual-territory-01',
            name: 'Avenor',
            number: '01',
            scene: '01.webp',
          },
          {
            id: 'visual-territory-70',
            name: 'Rhea',
            number: '70',
            scene: '70.webp',
          },
        ],
        country: { id: 'visual-territory-01' },
        countryFilter: 'all',
        countryHref: vi.fn(),
        asset: vi.fn(),
        search,
        document: {
          querySelector: (value: string) =>
            value === '#atlas-grid'
              ? grid
              : value === '#country-count'
                ? {}
                : card,
        },
      });
      return { card, html: grid.innerHTML };
    };
    expect(run('').card).toEqual({ loading: 'lazy', fetchPriority: 'auto' });
    expect(run('Rhea')).toMatchObject({
      card: { loading: 'eager', fetchPriority: 'high' },
    });
    expect(run('Rhea').html).toContain('Rhea');
    expect(run('Rhea').html).not.toContain('Avenor');
  });
});
