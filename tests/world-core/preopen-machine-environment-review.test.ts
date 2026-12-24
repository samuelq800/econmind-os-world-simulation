import { describe, it, expect } from 'vitest';
import { renderPreopenResidentMachineEnvironment } from '../../apps/world-api/src/runtime/preopen-machine-environment-review.js';
import { preopenDatabaseConfig } from '../../apps/world-api/src/runtime/registered-preopen-database-config.js';
const passwords = {
  world_v2_preopen_release: 'A'.repeat(43),
  world_v2_preopen_writer: 'B'.repeat(43),
  world_v2_preopen_fact: 'C'.repeat(43),
  world_v2_preopen_state: 'D'.repeat(43),
  world_v2_preopen_query: 'E'.repeat(43),
};
const p = {
  projectRef: 'vimksjrhaxdpnkvgsavz',
  sessionHost: 'aws-0-ap-northeast-1.pooler.supabase.com',
  passwords,
};
describe('PREOPEN candidate fixed machine environment formatting', () => {
  it('constructs only four resident URLs and validates exact existing parser, leaving release secret out', () => {
    const env = renderPreopenResidentMachineEnvironment(p);
    expect(Object.keys(env)).toHaveLength(6);
    expect(
      JSON.stringify(env).includes(passwords.world_v2_preopen_release),
    ).toBe(false);
    const c = preopenDatabaseConfig(env, p.projectRef);
    expect(c.map((x) => new URL(x.connectionString!).username)).toEqual(
      [
        'world_v2_preopen_query',
        'world_v2_preopen_writer',
        'world_v2_preopen_fact',
        'world_v2_preopen_state',
      ].map((r) => r + '.' + p.projectRef),
    );
    expect(
      c.every(
        (x) =>
          new URL(x.connectionString!).hostname === p.sessionHost &&
          new URL(x.connectionString!).port === '5432' &&
          typeof x.ssl === 'object' &&
          x.ssl.rejectUnauthorized === true,
      ),
    ).toBe(true);
    expect(() =>
      renderPreopenResidentMachineEnvironment({
        ...p,
        sessionHost: 'attacker.example',
      }),
    ).toThrow();
    expect(() =>
      renderPreopenResidentMachineEnvironment({
        ...p,
        passwords: {
          ...passwords,
          world_v2_preopen_query: passwords.world_v2_preopen_writer,
        },
      }),
    ).toThrow();
  });
});
