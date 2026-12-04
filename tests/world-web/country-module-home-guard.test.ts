import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { derivePlayerPreviewFile } from '../../scripts/player-preview-ux.mjs';

const base = 'apps/world-web/public/season1-immersive/';
const game = derivePlayerPreviewFile(
  'country-game.js',
  readFileSync(base + 'country-game.js', 'utf8'),
);
const context = readFileSync(base + 'country-context.js', 'utf8');
const roles = [
  'captain',
  'finance',
  'central_bank',
  'industry',
  'trade',
  'social',
];
const drawerSource = game.slice(
  game.indexOf(' function drawer('),
  game.indexOf(' const sourceNote='),
);
const blockedSource = game.slice(
  game.indexOf(' function officeActions('),
  game.indexOf(' commands.close=()=>'),
);
const dismissSource = game.slice(
  game.indexOf(" commands['country-dismiss']="),
  game.indexOf(" commands['country-sites']="),
);
const guardSource = context.slice(
  context.lastIndexOf('if(countryScope){openModule='),
);

function fixture(countryScope: string, role: string, available = true) {
  const classes = new Set(['country-map-home', 'country-bound']);
  const trigger = { isConnected: true, dataset: {}, focus: vi.fn() };
  const panel = {
    hidden: true,
    dataset: {} as Record<string, string>,
    scrollTop: 0,
    innerHTML: '',
    style: {} as Record<string, string>,
    setAttribute: vi.fn(),
    querySelectorAll: () => [],
    contains: () => false,
    querySelector: () => ({ focus: vi.fn() }),
  };
  const home = vi.fn(() => {
    classes.add('country-map-home');
    panel.hidden = true;
  });
  const authority = vi.fn(() => {
    throw Error('No authority allowed in module UI');
  });
  const toast = vi.fn();
  const sandbox = {
    countryScope,
    countryOffice: role,
    roles: Object.fromEntries(roles.map((key) => [key, { code: key }])),
    catalog: {
      modules: roles.map((key) => ({
        id: key,
        role: key,
        title: key,
        fields: [],
      })),
    },
    commands: {} as Record<string, (...args: unknown[]) => void>,
    document: {
      activeElement: trigger,
      body: { classList: { remove: (key: string) => classes.delete(key) } },
      querySelector: () => panel,
    },
    mapHome: home,
    role,
    esc: (value: string) => value.replaceAll('<', '&lt;'),
    window: {
      CountryGame: undefined as unknown,
      EconI18n: { refresh: vi.fn() },
    },
    toast,
    sourceSession: { cancel: vi.fn() },
    submit: authority,
    fetch: authority,
    localStorage: { setItem: authority },
  };
  const api = runInNewContext(
    `let sourceRequest=0,drawerReturnFocus=null,drawerReturnSelector=null,actionListScroll=0;
const sourceNote='Selected source';let openModule;
${drawerSource}\n${dismissSource}\n${blockedSource}
window.CountryGame=${available ? '{blockedModule,home:mapHome}' : 'undefined'};
${guardSource}
({openModule,commands,blockedModule})`,
    sandbox,
  ) as {
    openModule: (id: string) => void;
    commands: Record<
      string,
      (button?: {
        dataset: { module?: string; restoreModule?: string };
      }) => void
    >;
    blockedModule: (module: { title: string }) => void;
  };
  return { api, classes, panel, trigger, home, toast, authority };
}

describe('country module fail-closed visibility', () => {
  it.each(roles)(
    'keeps HOME and shows a returnable blocked panel for %s',
    (role) => {
      for (const country of ['01', '54', '70']) {
        for (const command of ['country-room', 'country-module']) {
          const f = fixture(country, role);
          f.api.commands[command]({ dataset: { module: role } });
          expect(f.classes.has('country-map-home')).toBe(true);
          expect(f.panel.hidden).toBe(false);
          expect(f.panel.innerHTML).toContain(
            'This public view cannot submit official actions.',
          );
          expect(f.panel.innerHTML).toContain('No World command was submitted');
          expect(f.panel.innerHTML).toContain('Back to country map');
          expect(f.panel.innerHTML).toContain('My Team in Season 1');
          f.api.commands['country-dismiss']();
          expect(f.home).not.toHaveBeenCalled();
          expect(f.trigger.focus).toHaveBeenCalledWith({ preventScroll: true });
          expect(f.panel.hidden).toBe(true);
          expect(f.authority).not.toHaveBeenCalled();
        }
      }
    },
  );

  it('keeps direct module navigation fail-closed and supports close with focus return', () => {
    const f = fixture('54', 'finance');
    f.api.openModule('finance');
    f.api.commands['country-dismiss']();
    expect(f.panel.hidden).toBe(true);
    expect(f.trigger.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(f.classes.has('country-map-home')).toBe(true);
    expect(f.authority).not.toHaveBeenCalled();
  });

  it('returns a blocked office action to its action list without remounting the map', () => {
    const f = fixture('70', 'finance');
    f.api.commands['country-functions']();
    f.panel.scrollTop = 180;
    f.api.commands['country-module']({ dataset: { module: 'finance' } });

    expect(f.panel.dataset.drawerView).toBe('action-blocked');
    expect(f.panel.innerHTML).toContain('Back to office actions');
    expect(f.panel.innerHTML).toContain('data-restore-module="finance"');
    f.api.commands['country-functions']({
      dataset: { restoreModule: 'finance' },
    });

    expect(f.panel.dataset.drawerView).toBe('action-list');
    expect(f.panel.scrollTop).toBe(180);
    expect(f.home).not.toHaveBeenCalled();
    expect(f.authority).not.toHaveBeenCalled();
  });

  it('retains the foreign-seat and unknown-module denial', () => {
    const f = fixture('54', 'finance');
    f.api.openModule('industry');
    f.api.openModule('missing');
    expect(f.toast).toHaveBeenCalledTimes(2);
    expect(f.panel.hidden).toBe(true);
    expect(f.classes.has('country-map-home')).toBe(true);
    expect(f.authority).not.toHaveBeenCalled();
  });

  it('retains toast-only fail-closed fallback when CountryGame is unavailable', () => {
    const f = fixture('54', 'finance', false);
    f.api.commands['country-room']({ dataset: { module: 'finance' } });
    expect(f.toast).toHaveBeenCalledWith(
      'World 实时数据与命令接口尚未接通；不能使用本地样例结算。',
    );
    expect(f.classes.has('country-map-home')).toBe(true);
    expect(f.authority).not.toHaveBeenCalled();
  });

  it('exports the blocked panel without changing the disabled local Confirm boundary', () => {
    expect(game).toContain('window.CountryGame={home:mapHome,blockedModule,');
    expect(game).toContain(
      "root.querySelector('.national-confirm').disabled=true",
    );
    expect(game).toContain('Local allocation cannot execute a World Command.');
  });
});
