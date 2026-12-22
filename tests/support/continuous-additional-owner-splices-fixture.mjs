import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
// Disposable fixture only: exact original owner and restricted execute
// grants, no actual production membership or changes.
export async function installAdditionalOwnerSplices(db, family) {
  const families = family === 'BOTH' ? ['SOCIAL', 'INDUSTRY'] : [family];
  const owners = [];
  for (const f of families) {
    const base =
      f === 'SOCIAL' ? 'world_v2_social_source_' : 'world_v2_industry_source_';
    const owner = base + 'owner';
    const relevant =
      f === 'SOCIAL'
        ? [
            'social_operating_match_publisher',
            'social_operating_match_publisher_revocation',
            'social_operating_source_revocation',
            'social_operating_match_publication',
          ]
        : [
            'postwar_industry_first_day_source',
            'postwar_industry_first_day_source_revocation',
            'postwar_industry_original_revocation',
            'postwar_industry_wage_publication',
          ];
    for (const r of [owner, base + 'publisher', base + 'reader'])
      await db.exec('create role ' + r + ' nologin');
    await db.exec('grant usage,create on schema world_v2 to ' + owner);
    for (const table of relevant)
      await db.exec('alter table world_v2.' + table + ' owner to ' + owner);
    owners.push([
      owner,
      f === 'SOCIAL'
        ? 'additional-social-owner-splice.sql'
        : 'additional-industry-owner-splice.sql',
    ]);
  }
  await db.exec(
    'create role world_v2_revocation_fence_owner nologin;grant usage,create on schema world_v2 to world_v2_revocation_fence_owner',
  );
  await db.exec(
    "create table world_v2.postwar_source_revocation_fence(world_id text,revision bigint);insert into world_v2.postwar_source_revocation_fence values('WORLD_FIXTURE',0);alter table world_v2.postwar_source_revocation_fence owner to world_v2_revocation_fence_owner;alter table world_v2.postwar_source_revocation_fence enable row level security;alter table world_v2.postwar_source_revocation_fence force row level security;create policy fixture_owner on world_v2.postwar_source_revocation_fence to world_v2_revocation_fence_owner using(current_user='world_v2_revocation_fence_owner' and world_id=current_setting('econmind.revocation_fence_world',true)) with check(current_user='world_v2_revocation_fence_owner' and world_id=current_setting('econmind.revocation_fence_world',true));",
  );
  await db.exec(
    "create function world_v2.advance_postwar_revocation_fence() returns trigger language plpgsql as $$begin update world_v2.postwar_source_revocation_fence set revision=revision+1 where world_id='WORLD_FIXTURE';return new;end$$;",
  );
  for (const n of [
    'runtime_admission_publication_revocation',
    'social_operating_match_publisher_revocation',
    'social_operating_source_revocation',
    'postwar_industry_first_day_source_revocation',
    'postwar_industry_original_revocation',
  ]) {
    if (
      !(await db.query("select to_regclass('world_v2.'||$1::text) t", [n]))
        .rows[0].t
    )
      await db.exec('create table world_v2.' + n + '(world_id text)');
    await db.exec(
      'create trigger a00_postwar_revocation_fence before insert on world_v2.' +
        n +
        ' for each row execute function world_v2.advance_postwar_revocation_fence()',
    );
  }
  for (const [r, file] of [
    ...owners,
    ['world_v2_revocation_fence_owner', 'additional-fence-owner-splice.sql'],
  ]) {
    await db.exec('set role ' + r);
    await db.exec(
      await readFile(
        new URL(
          '../../database/proposals/continuous-owner/' + file,
          import.meta.url,
        ),
        'utf8',
      ),
    );
    await db.exec('reset role');
  }
  await db.exec(
    'revoke create on schema world_v2 from ' +
      owners.map((x) => x[0]).join(',') +
      ',world_v2_revocation_fence_owner',
  );
}

export async function additionalOwnerFixture(cluster) {
  if (!process.env.FIXTURE_PORT) return new PGlite();
  const port = Number(process.env.FIXTURE_PORT);
  assert.ok(Number.isSafeInteger(port) && port > 0 && port <= 65535);
  const { default: pg } = await import('pg');
  const c = new pg.Client({
    host: '127.0.0.1',
    port,
    database: 'postgres',
    user: 'postgres',
    password: 'fixture-only-password',
    statement_timeout: 10000,
  });
  await c.connect();
  const v = (
    await c.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(v.n, cluster);
  assert.equal(v.host, '127.0.0.1');
  assert.match(v.v, /PostgreSQL 17\./);
  return {
    query: (s, a) => c.query(s, a),
    exec: (s) => c.query(s),
    close: () => c.end(),
  };
}
