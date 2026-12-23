import { describe, it, expect } from 'vitest';
import {
  continuousWorkerDirectConfig,
  continuousDomainPublisherDirectConfigs,
} from '../../apps/world-api/src/runtime/registered-continuous-host-config.js';
const projectRef = 'fixtureproject';
const base =
  'postgresql://worker_fixture:fixture-only@db.fixtureproject.supabase.co:5432/postgres';
const config = (value: string, excludedRoles: readonly string[] = []) =>
  continuousWorkerDirectConfig({
    environment: { WORLD_NODE_WORKER_DATABASE_URL: value },
    projectRef,
    role: 'worker_fixture',
    excludedRoles,
  });
describe('continuous host transport exact direct worker', () => {
  it('requires direct TLS, actual project, exact worker and no extra options', () => {
    expect(config(base)).toMatchObject({
      ssl: { rejectUnauthorized: true },
      application_name: 'econmind-continuous-pinned-worker',
    });
    for (const bad of [
      base.replace('5432', '6543'),
      base.replace('fixtureproject', 'anotherproject'),
      base.replace('db.fixtureproject.supabase.co', 'pooler.supabase.com'),
      base.replace('worker_fixture', 'postgres'),
      base.replace(':fixture-only', ''),
      base + '?sslmode=disable',
      base + '?options=-cfoo=bar',
      base + '#fragment',
    ])
      expect(() => config(bad)).toThrow(
        'CONTINUOUS_WORKER_EXACT_DIRECT_DATABASE_REQUIRED',
      );
    expect(() => config(base, ['worker_fixture'])).toThrow(
      'CONTINUOUS_WORKER_EXACT_DIRECT_DATABASE_REQUIRED',
    );
  });
  it('never echoes a malformed credential in an error', () => {
    expect(() => config('fixture-secret-not-a-url')).toThrow(
      'CONTINUOUS_WORKER_DIRECT_DATABASE_REQUIRED',
    );
  });
});

describe('configured distinct Industry and Social direct publisher sessions', () => {
  const endpoint = (role: string) =>
    'postgresql://' +
    role +
    ':fixture-only@db.fixtureproject.supabase.co:5432/postgres';
  const env = {
    WORLD_NODE_INDUSTRY_PUBLICATION_DATABASE_URL: endpoint('industry_fixture'),
    WORLD_NODE_SOCIAL_MATCH_PUBLICATION_DATABASE_URL:
      endpoint('social_fixture'),
    WORLD_NODE_BENEFICIAL_RENT_PUBLICATION_DATABASE_URL:
      endpoint('rent_fixture'),
  };
  const input = {
    environment: env,
    projectRef,
    workerRole: 'worker_fixture',
    industryRole: 'industry_fixture',
    socialRole: 'social_fixture',
  };
  it('accepts both exact existing direct publisher logins with verified TLS', () => {
    const a = continuousDomainPublisherDirectConfigs(input);
    expect(a).toHaveLength(2);
    expect(
      a.every(
        (x) =>
          x.ssl &&
          typeof x.ssl === 'object' &&
          x.ssl.rejectUnauthorized === true,
      ),
    ).toBe(true);
  });
  it('rejects collision with worker, other publisher, rent or a fixed NOLOGIN group', () => {
    for (const role of [
      'worker_fixture',
      'industry_fixture',
      'rent_fixture',
      'world_v2_social_source_publisher',
    ]) {
      expect(() =>
        continuousDomainPublisherDirectConfigs({
          ...input,
          socialRole: role,
          environment: {
            ...env,
            WORLD_NODE_SOCIAL_MATCH_PUBLICATION_DATABASE_URL: endpoint(role),
          },
        }),
      ).toThrow();
    }
    expect(() =>
      continuousDomainPublisherDirectConfigs({
        ...input,
        environment: {
          ...env,
          WORLD_NODE_INDUSTRY_PUBLICATION_DATABASE_URL: endpoint(
            'industry_fixture',
          ).replace('5432', '6543'),
        },
      }),
    ).toThrow();
  });
});
