import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { derivePlayerPreviewFile } from '../../scripts/player-preview-ux.mjs';

const dir = new URL(
  '../../apps/world-web/public/season1-immersive/',
  import.meta.url,
);
const source = (file: string) => readFileSync(new URL(file, dir), 'utf8');
const published = (file: string) => derivePlayerPreviewFile(file, source(file));
const translations = published('i18n.js');
const atlas = published('countries/countries.js');
const dictionary = JSON.parse(published('locales/dictionary.json')) as Record<
  string,
  string
>;
const phrases = JSON.parse(published('locales/phrases.json')) as Record<
  string,
  string
>;
const englishSource = JSON.parse(
  published('locales/english-source.json'),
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
  it('deterministically derives the static display from exact selected inputs', () => {
    const raw = source('country-game.js');
    const display = published('country-game.js');
    const commandIds = (script: string) =>
      [...script.matchAll(/commands\['([^']+)'\]\s*=/gu)]
        .map((match) => match[1])
        .sort();
    expect(display).not.toBe(raw);
    expect(derivePlayerPreviewFile('country-game.js', raw)).toBe(display);
    expect(
      derivePlayerPreviewFile.bind(null, 'country-game.js', raw + '\n'),
    ).toThrow('PLAYER_PREVIEW_DISPLAY_INPUT_MISMATCH:country-game.js');
    expect(() => published('country-context.js')).toThrow(
      'PLAYER_PREVIEW_DISPLAY_INPUT_MISMATCH:country-context.js',
    );
    expect(commandIds(display)).toEqual(commandIds(raw));
  });

  it.each([
    [
      'stocks',
      { available: '710000.001230', unit: 'tonne', bufferDays: '76' },
      'available: 710000.001230 · unit: tonne · bufferDays: 76',
    ],
    [
      'population-services',
      { hospitalBeds: 0, waterDomesticM3Day: '0.000083' },
      'hospitalBeds: 0 · waterDomesticM3Day: 0.000083',
    ],
  ] as const)(
    'keeps %s quantities, units and source JSON verbatim in the translated drawer',
    (slug, row, expected) => {
      const game = published('country-game.js');
      const render = runInNewContext(
        game.slice(
          game.indexOf(' const sourceGlance='),
          game.indexOf(' let sourceCatalogue='),
        ) +
          game.slice(
            game.indexOf(' function sourceRecord('),
            game.indexOf(' function sourcePage('),
          ) +
          '\nsourceRecord',
        { sourceSelected: slug, esc: String },
      ) as (record: object, index: number) => string;
      const html = render(row, 0);
      expect(html).toContain(`data-no-translate>${expected}</p>`);
      expect(html).toContain('<summary>Inspect all source fields</summary>');
      expect(html).toContain(
        '<pre class="national-source-json" data-no-translate',
      );
      expect(html).toContain(JSON.stringify(row, null, 2));
    },
  );

  it('keeps metric provenance out of translation without hiding localized controls', () => {
    const game = published('country-game.js');
    const render = runInNewContext(
      game.slice(
        game.indexOf(' function metricEntry('),
        game.indexOf(' function showMetric('),
      ) + '\nmetricEntry',
      {
        metricSources: () => ({
          exact: '1.20',
          unit: 'tonne',
          dataset: 'stocks',
          field: 'usePerDay',
          sourcePointer: '/15/usePerDay',
        }),
        sourceStats: () => [],
        metricState: () => 'STATIC_BASELINE',
        metricAttributes: () => '',
        esc: String,
      },
    ) as (key: string) => string;
    const html = render('stocks');
    expect(html).toContain('<summary>Source record & units</summary>');
    expect(html).toContain('<strong data-no-translate');
    expect(html).toContain('<span data-no-translate>stocks · usePerDay');
    expect(html).toContain('data-no-translate>/15/usePerDay<br>');
  });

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

  it.each([
    [
      '?role=trade&country=70&view=atlas#facilities',
      '?role=trade&country=70#facilities',
    ],
    ['70/?role=trade&view=atlas#resources', '?role=trade&country=70#resources'],
    ['?country=70#facilities', '?country=70#facilities'],
  ])(
    'keeps the country panel reloadable after dismissing %s',
    (entry, expected) => {
      const base = new URL('https://example.invalid/prefix/countries/');
      const url = new URL(entry, base);
      const dialog = Object.assign(new EventTarget(), { open: true });
      const history = { state: { page: 1 }, replaceState: vi.fn() };
      const location = { replace: vi.fn() };
      const start = atlas.indexOf('mountAtlasReturn();');
      runInNewContext(
        atlas.slice(start, atlas.indexOf('updateView();', start)),
        {
          mountAtlasReturn: vi.fn(),
          base,
          url,
          history,
          location,
          country: { number: '70' },
          document: {
            body: { dataset: entry.startsWith('70/') ? { country: '70' } : {} },
            querySelector: (selector: string) =>
              selector === '#atlas-dialog' ? dialog : null,
          },
        },
      );
      expect(url.href).toBe(new URL(entry, base).href);
      dialog.open = false;
      dialog.dispatchEvent(new Event('close'));
      expect(url.href).toBe(new URL(expected, base).href);
      if (entry.startsWith('70/')) {
        expect(location.replace).toHaveBeenCalledWith(url.href);
        expect(history.replaceState).not.toHaveBeenCalled();
      } else {
        expect(location.replace).not.toHaveBeenCalled();
        if (entry === expected)
          expect(history.replaceState).not.toHaveBeenCalled();
        else
          expect(history.replaceState).toHaveBeenCalledWith(
            history.state,
            '',
            url,
          );
      }
    },
  );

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

describe('country planning desk', () => {
  it('keeps the map focus ring inside the clipped scene and strengthens only narrow atlas backdrops', () => {
    expect(published('country-game.css')).toMatch(
      /\.national-geographic-viewport:focus-visible\s*\{\s*outline-offset:\s*-\d+px;/u,
    );
    const file = 'countries/countries.css';
    const backdrop =
      '@media(max-width:360px){.atlas-country:after{background:linear-gradient(transparent,#021821f2)}}\n';
    const css = published(file);
    expect(css).toContain(backdrop);
    expect(css.replace(backdrop, '')).toBe(source(file));
  });

  it('names the office and late-mounted map separately across language changes', () => {
    const start = translations.indexOf('const mapTools=');
    const end = translations.indexOf(
      "let control=document.querySelector('#language-switch')",
      start,
    );
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    let label: string | null = null;
    const toolbar = {
      getAttribute: () => label,
      setAttribute: (name: string, value: string) => {
        expect(name).toBe('aria-label');
        label = value;
      },
    };
    const apply = (language: 'en' | 'zh', mounted = true) =>
      runInNewContext(translations.slice(start, end), {
        document: {
          querySelector: (selector: string) =>
            mounted && selector.includes('.national-map-toolbar')
              ? toolbar
              : null,
        },
        translate: translate(language),
        englishSource,
      });
    apply('en', false);
    expect(label).toBeNull();
    apply('zh');
    expect(label).toBe('地图工具');
    apply('en');
    expect(label).toBe('Map tools');
    label = 'Custom map name';
    apply('zh');
    expect(label).toBe('Custom map name');
    expect(published('country-game.js')).toContain(
      '<nav class="national-tools" aria-label="Office tools">',
    );
    expect(translate('zh')('Office tools')).toBe('操作台工具');
  });

  it('labels the language group on each translation and separates country and map names', () => {
    expect(translations).toContain("control.setAttribute('role','group')");
    expect(translations).toContain(
      "control.setAttribute('aria-label',translate('Interface language'))",
    );
    expect(translate('zh')('Interface language')).toBe('界面语言');
    expect(atlas).toContain('aria-label="${esc(country.name)} · 互动地图"');
    expect(translate('en')('Sample · 互动地图')).toBe(
      'Sample · Interactive map',
    );
  });

  it('keeps partially visible keyboard presets and toolbar buttons in view without moving the drawer', () => {
    const game = published('country-game.js');
    const anchor =
      "root.querySelector('.national-tools').append(sourceButton);";
    const start = game.indexOf(anchor);
    const end = game.indexOf(
      "root.querySelector('.national-world-status strong')",
      start,
    );
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const scrollBy = vi.fn();
    const listen = vi.fn();
    runInNewContext(game.slice(start + anchor.length, end), {
      root: { addEventListener: listen },
      window: { innerHeight: 390, scrollBy },
    });
    const focus = listen.mock.calls.find(([event]) => event === 'focusin')?.[1];
    expect(focus).toBeTypeOf('function');
    const move = (button: string, top: number, bottom: number) =>
      focus({
        target: {
          matches: (selector: string) => selector.split(', ').includes(button),
          getBoundingClientRect: () => ({ top, bottom }),
        },
      });
    move('.national-tokens button:focus-visible', 363.32, 403.32);
    move('.national-tools button:focus-visible', -11.78, 32.22);
    expect(scrollBy.mock.calls).toEqual([
      [{ top: 20, behavior: 'instant' }],
      [{ top: -18, behavior: 'instant' }],
    ]);
    scrollBy.mockClear();
    move('.national-tokens button:focus-visible', 140, 180);
    move('.national-tools button:focus-visible', 410, 454);
    move('.national-tokens button', 363, 403);
    move('.national-drawer button:focus-visible', -12, 32);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('shows the actual cumulative allocation on every finance preset', () => {
    const game = published('country-game.js');
    const tokens = game.slice(
      game.indexOf('<div class="national-tokens">'),
      game.indexOf('<div class="national-slider">'),
    );
    const markup = runInNewContext('`' + tokens + '`', {
      office: { max: 30, step: 5, label: 'Operating cover', unit: 'days' },
      plan: { amount: 10 },
      role: 'finance',
    }) as string;
    for (const days of [5, 10, 15, 20, 25, 30]) {
      expect(markup).toMatch(
        new RegExp(
          'data-value="' + days + '"[^>]*><span>' + days + 'd</span>',
          'u',
        ),
      );
    }
    expect(markup.match(/class="allocated"/gu)).toHaveLength(2);
  });

  it('explains local-only controls and announces results in the published page', () => {
    expect(published('country-game.js')).toContain(
      'aria-live="polite" aria-atomic="true"',
    );
    expect(translate('zh')('How this estimate works')).toBe('试算依据');
    expect(translate('zh')('Official source intel')).toBe('官方来源资料');
    expect(
      translate('zh')(
        'Adjust the amount to preview the result. Local plans cannot send orders.',
      ),
    ).toBe('调整数值即可试算。本地方案无法发送指令。');
    expect(published('country-game.css')).toContain('grid-area: plan');
  });
});

describe('source dossier display and recovery', () => {
  const game = published('country-game.js');

  it('localizes empty, unavailable and recovery labels without rewriting the source identifier', () => {
    const zh = translate('zh');
    const en = translate('en');
    for (const [label, localized] of [
      ['Source intel', '来源资料'],
      ['No source row for this country.', '本国暂无来源记录。'],
      [
        'Source unavailable. No value substituted.',
        '来源暂不可用，未使用替代值。',
      ],
      ['Retry read →', '重新读取 →'],
      ['← All dossiers', '← 全部资料'],
      ['Inspect all source fields', '查看全部来源字段'],
      [
        'stocks · Source units · Proposals unexecuted',
        'stocks · 原始单位 · 提案未执行',
      ],
    ] as const) {
      expect(zh(label)).toBe(localized);
      expect(en(label)).toBe(label);
    }
    expect(game).toContain('Records: ${result.total}');
    expect(zh('This country · Records: 0')).toBe('本国 · 记录数: 0');
    expect(zh('Global source · Records: 1')).toBe('全球来源 · 记录数: 1');
  });

  it('restores the selected row and scroll only within the same open source drawer', () => {
    const close = { focus: vi.fn() };
    const row = { dataset: { slug: 'stocks' }, focus: vi.fn() };
    const panel = {
      hidden: true,
      scrollTop: 0,
      style: {},
      dataset: {},
      querySelector: () => close,
      querySelectorAll: () => [row],
    };
    const { drawer, sourceList } = runInNewContext(
      game.slice(
        game.indexOf(' function drawer('),
        game.indexOf(' function sourceRecord('),
      ) + '\n({drawer,sourceList})',
      {
        document: { querySelector: () => panel },
        window: {},
        esc: String,
        sourceRequest: 0,
        sourceSession: { cancel: vi.fn() },
        role: 'demo',
        sourceOffice: {},
        sourceCatalogue: [
          { dataset: 'stocks', associations: { countryFields: ['country'] } },
        ],
        sourceSelected: 'stocks',
        sourceReturn: null,
        c: () => ({ name: 'Demo' }),
      },
    ) as {
      drawer: (title: string, body: string) => void;
      sourceList: () => void;
    };
    sourceList();
    expect(close.focus).toHaveBeenCalledOnce();
    panel.scrollTop = 640;
    drawer('Source intel', 'Reading…');
    drawer('Source intel', 'No source row for this country.');
    sourceList();
    expect(panel.scrollTop).toBe(640);
    expect(row.focus).toHaveBeenCalledWith({ preventScroll: true });
    drawer('Source intel', 'Details');
    panel.hidden = true;
    sourceList();
    expect(panel.scrollTop).toBe(0);
    expect(row.focus).toHaveBeenCalledOnce();
  });
});
