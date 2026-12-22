import { createHash } from 'node:crypto';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  readRetainedH9ReadUpgrade,
  applyRetainedH9ReadUpgrade,
} from '../support/upgrade-retained-h9-current-read.js';

const root = path.resolve(import.meta.dirname, '../..');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
async function fixture() {
  const plan = await readRetainedH9ReadUpgrade(root);
  const db = new PGlite();
  await db.exec(
    'create schema world_v2; create role world_v2_postwar_projection_owner nologin;',
  );
  const tables = new Set(
    plan.functions.flatMap((f) =>
      [...f.statement.matchAll(/world_v2\.([a-z_]+)%rowtype/gu)].map(
        (m) => m[1],
      ),
    ),
  );
  for (const table of tables)
    await db.exec(`create table world_v2.${table}(fixture_only integer);`);
  for (const fn of plan.functions) {
    const old = fn.oldStatement;
    expect(hash(old.match(/as \$\$([\s\S]*)\$\$;$/u)![1]!)).toBe(
      fn.oldBodySha256,
    );
    await db.exec(old.replace('create or replace function', 'create function'));
    await db.exec(
      `alter function ${fn.signature} owner to world_v2_postwar_projection_owner; revoke all on function ${fn.signature} from public;`,
    );
  }
  // This is actual disposable PostgreSQL catalog/DDL, not a runtime/source fixture.
  return { plan, db, client: db as unknown as Pick<PoolClient, 'query'> };
}

describe('fixed H9 current-reader upgrade', () => {
  it('preserves OID, owner, ACL and contracts, then rejects a repeated upgrade', async () => {
    const f = await fixture();
    try {
      const defaultSignature = f.plan.functions[1]!.signature;
      const beforeDefault = await f.db.query<{
        raw: string;
        expression: string;
      }>(
        'select proargdefaults::text as raw,pg_get_expr(proargdefaults,0) as expression from pg_proc where oid=to_regprocedure($1)',
        [defaultSignature],
      );
      const receipt = await applyRetainedH9ReadUpgrade(f.client, f.plan);
      const afterDefault = await f.db.query<{
        raw: string;
        expression: string;
      }>(
        'select proargdefaults::text as raw,pg_get_expr(proargdefaults,0) as expression from pg_proc where oid=to_regprocedure($1)',
        [defaultSignature],
      );
      // PostgreSQL 16 retains parser locations; PGlite's newer engine may
      // normalize them. Both declarations still exercise different prefixes.
      expect(beforeDefault.rows[0]!.raw).toContain('CONST');
      expect(afterDefault.rows[0]!.raw).toContain('CONST');
      expect(afterDefault.rows[0]!.expression).toBe(
        beforeDefault.rows[0]!.expression,
      );
      expect(afterDefault.rows[0]!.expression).toBe('NULL::text');
      expect(receipt.status).toBe('COMMITTED_AND_READ_BACK');
      expect(receipt.snapshots).toHaveLength(3);
      await expect(
        applyRetainedH9ReadUpgrade(f.client, f.plan),
      ).rejects.toThrow('EXACT_OLD_READ_BODY_REQUIRED');
      for (const fn of f.plan.functions) {
        const q = await f.db.query<{ prosrc: string }>(
          'select prosrc from pg_proc where oid=to_regprocedure($1)',
          [fn.signature],
        );
        expect(hash(q.rows[0]!.prosrc)).toBe(fn.newBodySha256);
      }
    } finally {
      await f.db.close();
    }
  });
  it('rejects a changed default expression and rolls back prior function replacements', async () => {
    const f = await fixture();
    try {
      const altered = f.plan.functions[1]!;
      await f.db.exec(
        altered.oldStatement.replace('default null', "default 'changed'::text"),
      );
      await expect(
        applyRetainedH9ReadUpgrade(f.client, f.plan),
      ).rejects.toThrow('FUNCTION_OID_OWNER_ACL_CONTRACT_MUST_REMAIN');
      const original = f.plan.functions[0]!;
      const body = await f.db.query<{ prosrc: string }>(
        'select prosrc from pg_proc where oid=to_regprocedure($1)',
        [original.signature],
      );
      expect(hash(body.rows[0]!.prosrc)).toBe(original.oldBodySha256);
      const defaults = await f.db.query<{ expression: string }>(
        'select pg_get_expr(proargdefaults,0) as expression from pg_proc where oid=to_regprocedure($1)',
        [altered.signature],
      );
      expect(defaults.rows[0]!.expression).toBe("'changed'::text");
    } finally {
      await f.db.close();
    }
  });
  it('rolls back earlier replacements when a later installed body is unknown', async () => {
    const f = await fixture();
    try {
      const altered = f.plan.functions[2]!;
      await f.db.exec(
        altered.statement.replace(
          'as $$',
          () => 'as $$\n-- unexpected installed body\n',
        ),
      );
      await expect(
        applyRetainedH9ReadUpgrade(f.client, f.plan),
      ).rejects.toThrow('EXACT_OLD_READ_BODY_REQUIRED');
      for (const fn of f.plan.functions.slice(0, 2)) {
        const q = await f.db.query<{ prosrc: string }>(
          'select prosrc from pg_proc where oid=to_regprocedure($1)',
          [fn.signature],
        );
        expect(hash(q.rows[0]!.prosrc)).toBe(fn.oldBodySha256);
      }
    } finally {
      await f.db.close();
    }
  });
});
