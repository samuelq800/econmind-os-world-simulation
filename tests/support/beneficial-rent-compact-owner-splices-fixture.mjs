/** Disposable-only original NOLOGIN owner and forced RLS fixture. */
import { readFile } from 'node:fs/promises';
export async function installFixtureOwnerSplices(db, includeActor) {
  const roles = [
    'world_v2_beneficial_rent_source_owner',
    'world_v2_beneficial_rent_source_reader',
    'world_v2_beneficial_rent_source_publisher',
    'world_v2_revocation_fence_owner',
    'world_v2_actor_registry_owner',
    'world_v2_actor_registry_reader',
    'world_v2_actor_registry_publisher',
  ];
  for (const role of roles) {
    if (
      !(await db.query('select 1 from pg_roles where rolname=$1', [role])).rows
        .length
    )
      await db.exec('create role ' + role + ' nologin');
  }
  await db.exec(
    'grant usage,create on schema world_v2 to world_v2_beneficial_rent_source_owner,world_v2_revocation_fence_owner,world_v2_actor_registry_owner;grant select on world_v2.command_submission to world_v2_beneficial_rent_source_owner;',
  );
  for (const n of [
    'postwar_beneficial_rent_source',
    'postwar_beneficial_rent_revocation',
    'postwar_beneficial_rent_publication',
    'postwar_beneficial_rent_publication_revocation',
  ]) {
    const t = 'world_v2.' + n;
    await db.exec(
      'alter table ' +
        t +
        ' owner to world_v2_beneficial_rent_source_owner;alter table ' +
        t +
        ' enable row level security;alter table ' +
        t +
        ' force row level security;',
    );
    const pred =
      "current_user='world_v2_beneficial_rent_source_owner' and world_id=current_setting('econmind.beneficial_rent_world',true)";
    await db.exec(
      'create policy fixture_rent_owner on ' +
        t +
        ' to world_v2_beneficial_rent_source_owner using(' +
        pred +
        ') with check(' +
        pred +
        ')',
    );
  }
  await db.exec(
    'alter table world_v2.postwar_source_revocation_fence owner to world_v2_revocation_fence_owner;alter table world_v2.postwar_source_revocation_fence enable row level security;alter table world_v2.postwar_source_revocation_fence force row level security;',
  );
  const pred =
    "current_user='world_v2_revocation_fence_owner' and world_id=current_setting('econmind.revocation_fence_world',true)";
  await db.exec(
    'create policy fixture_fence_owner on world_v2.postwar_source_revocation_fence to world_v2_revocation_fence_owner using(' +
      pred +
      ') with check(' +
      pred +
      ')',
  );
  if (includeActor)
    await db.exec(
      'alter table world_v2.world_actor_binding owner to world_v2_actor_registry_owner;alter table world_v2.world_actor_binding_revocation owner to world_v2_actor_registry_owner;',
    );
  for (const [owner, file] of [
    [
      'world_v2_beneficial_rent_source_owner',
      'beneficial-rent-formal-source-owner-splice.sql',
    ],
    [
      'world_v2_revocation_fence_owner',
      'beneficial-rent-formal-fence-owner-splice.sql',
    ],
    ...(includeActor
      ? [
          [
            'world_v2_actor_registry_owner',
            'beneficial-rent-formal-actor-owner-splice.sql',
          ],
        ]
      : []),
  ]) {
    await db.exec('set role ' + owner);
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
    'revoke create on schema world_v2 from world_v2_beneficial_rent_source_owner,world_v2_revocation_fence_owner,world_v2_actor_registry_owner',
  );
}
