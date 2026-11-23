/** Fixed TEST_ONLY clone upgrade. No full proposal reinstallation, grants,
 * source publication, economic mutation or production connection. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PoolClient } from 'pg';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
export async function readRetainedH9ReadUpgrade(repositoryRoot: string) {
  const raw = await readFile(
    path.join(
      repositoryRoot,
      'tests/support/retained-h9-current-read-upgrade.json',
    ),
    'utf8',
  );
  const plan = JSON.parse(raw) as {
    schemaVersion: string;
    sources: { name: string; oldSha256: string; newSha256: string }[];
    functions: {
      signature: string;
      oldBodySha256: string;
      newBodySha256: string;
      statement: string;
      oldStatement: string;
    }[];
  };
  assert.equal(plan.schemaVersion, 'isolated-h9-current-read-upgrade-v1');
  assert.equal(plan.functions.length, 3);
  for (const source of plan.sources)
    assert.equal(
      sha(
        await readFile(
          path.join(repositoryRoot, 'database/proposals', source.name + '.sql'),
          'utf8',
        ),
      ),
      source.newSha256,
    );
  for (const fn of plan.functions) {
    const body = fn.statement.match(/as \$\$([\s\S]*)\$\$;$/u)?.[1];
    assert(body);
    assert.equal(sha(body), fn.newBodySha256);
    assert(fn.statement.startsWith('create or replace function world_v2.'));
  }
  return { ...plan, planSha256: sha(raw) };
}

export async function applyRetainedH9ReadUpgrade(
  client: Pick<PoolClient, 'query'>,
  plan: Awaited<ReturnType<typeof readRetainedH9ReadUpgrade>>,
) {
  const snapshots: Record<string, unknown>[] = [];
  // pg_node_tree stores parser byte offsets in proargdefaults. Compare its
  // deparsed SQL expression while retaining every other catalog attribute.
  const inspect = async (signature: string) => {
    const rows = (
      await client.query(
        "select p.prosrc, (to_jsonb(p)-'prosrc'-'proargdefaults') || jsonb_build_object('defaultExpressions',pg_get_expr(p.proargdefaults,0)) as metadata, pg_get_userbyid(p.proowner) as owner from pg_proc p where p.oid=to_regprocedure($1)",
        [signature],
      )
    ).rows;
    assert.equal(rows.length, 1, 'EXACT_INSTALLED_READ_FUNCTION_REQUIRED');
    return rows[0] as { prosrc: string; metadata: unknown; owner: string };
  };
  await client.query('begin');
  try {
    for (const fn of plan.functions) {
      const before = await inspect(fn.signature);
      assert.equal(before.owner, 'world_v2_postwar_projection_owner');
      assert.equal(
        sha(before.prosrc),
        fn.oldBodySha256,
        'EXACT_OLD_READ_BODY_REQUIRED',
      );
      await client.query(fn.statement);
      const after = await inspect(fn.signature);
      assert.equal(sha(after.prosrc), fn.newBodySha256);
      assert.deepEqual(
        after.metadata,
        before.metadata,
        'FUNCTION_OID_OWNER_ACL_CONTRACT_MUST_REMAIN',
      );
      snapshots.push({ signature: fn.signature, before, after });
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
  // Separate post-commit readback. An unknown COMMIT must never be retried.
  for (const fn of plan.functions)
    assert.equal(sha((await inspect(fn.signature)).prosrc), fn.newBodySha256);
  return {
    classification: 'ISOLATED_H9_READ_FUNCTION_UPGRADE',
    status: 'COMMITTED_AND_READ_BACK',
    planSha256: plan.planSha256,
    sources: plan.sources,
    snapshots,
  };
}
