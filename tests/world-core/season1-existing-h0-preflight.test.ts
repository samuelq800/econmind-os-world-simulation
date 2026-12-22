// Compiler and catalog tests only. The full installer still requires PG17.
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import {
  attachConflicts,
  reviewObserverProgram,
  reviewPrograms,
} from '../../scripts/season1-existing-h0.mjs';

const inputs = {
  before: 'a'.repeat(64),
  blocked: 'b'.repeat(64),
  binding: 'c'.repeat(64),
  target: 'd'.repeat(64),
  expires: '2000-01-01T00:00:00.000Z',
};

it('requires exactly the six pre-install inputs for the observer alone', () => {
  const initial = { ...inputs, registrar: 1 };
  for (const key of Object.keys(initial)) {
    expect(() =>
      reviewObserverProgram({ ...initial, [key]: undefined }),
    ).toThrow('EXISTING_H0_REGISTRATION');
  }
  for (const key of ['writer', 'reader', 'sourceReader', 'admissionOid']) {
    expect(() =>
      reviewObserverProgram({ ...initial, [key]: undefined }),
    ).toThrow('EXISTING_H0_REGISTRATION');
  }
  expect(() => reviewPrograms(initial)).toThrow('EXISTING_H0_REGISTRATION');
});

it('uses the same read-only attach check before any stage can write', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema world_v2;
      create table world_v2.opening_seed(world_id text);
      create table world_v2.runtime_opening_admission(world_id text);
      create function world_v2.read_season1_simulation_source(integer)
        returns int language sql as 'select 1';
      create policy season1_490_fixed_seed_read on world_v2.runtime_opening_admission;
      set search_path=pg_catalog,pg_temp;`);
    const {
      rows: [registration],
    } = await db.query<{ registrar: number }>(
      'select current_user::regrole::oid::int as registrar',
    );
    const initial = { ...inputs, ...registration };
    const observe = reviewObserverProgram(initial);
    expect(observe).toContain('create role world_v2_season1_h0_writer login');
    expect(observe).toContain('create role world_v2_season1_h0_reader login');

    // Separate fixture setup. Only the native test executes the signed installer
    // and authenticates as the observer. Use actual catalog OIDs here too.
    await db.exec(`
      create role world_v2_season1_h0_writer login noinherit;
      create role world_v2_season1_h0_reader login noinherit;
      create role fixture_api login noinherit;`);
    await db.exec('begin isolation level repeatable read read only');
    const {
      rows: [identities],
    } = await db.query<{
      writer: number;
      reader: number;
      sourceReader: number;
      admissionOid: number;
    }>(`
      select 'world_v2_season1_h0_writer'::regrole::oid::int as writer,
             'world_v2_season1_h0_reader'::regrole::oid::int as reader,
             'fixture_api'::regrole::oid::int as "sourceReader",
             'world_v2.runtime_opening_admission'::regclass::oid::int as "admissionOid"
      where current_setting('transaction_read_only') = 'on'
        and current_setting('transaction_isolation') = 'repeatable read'`);
    await db.exec('rollback');
    const full = { ...initial, ...identities };
    const { enroll, attach, observe: reconstructed } = reviewPrograms(full);
    expect(reconstructed).toBe(observe);
    for (const key of Object.keys(identities!)) {
      expect(() => reviewPrograms({ ...full, [key]: undefined })).toThrow(
        'EXISTING_H0_REGISTRATION',
      );
    }
    expect(() =>
      reviewPrograms({ ...full, writer: identities!.reader }),
    ).toThrow('EXISTING_H0_REGISTRATION');
    const stages = [observe, enroll, `begin; ${attach}`];
    const guards = stages.map((sql) => {
      const match = sql.match(
        /do \$attach_slots\$[\s\S]*?end \$attach_slots\$;/u,
      );
      expect(match).not.toBeNull();
      expect(sql.slice(0, match!.index)).not.toMatch(
        /\b(create|alter|drop|grant|revoke|insert|update|delete|truncate)\b/iu,
      );
      return match![0];
    });
    expect(new Set(guards).size).toBe(1);
    expect(guards[0]).toContain(attachConflicts);
    await db.exec(`begin read only; ${guards[0]} rollback;`);

    await db.exec('create table world_v2.season1_simulation_permit(id int)');
    for (const sql of stages) {
      try {
        await expect(db.exec(sql)).rejects.toMatchObject({
          code: '42710',
          message:
            'SEASON1_ATTACH_CONFLICT relation/type world_v2.season1_simulation_permit',
        });
      } finally {
        await db.exec('rollback');
      }
    }
    await db.exec(`
      create role world_v2_season1_490_release nologin;
      create type world_v2.opening_seed_simulation_source as enum ('test');
      create function world_v2.read_season1_simulation_source(text)
        returns int language sql as 'select 1';
      create policy season1_490_fixed_seed_read on world_v2.opening_seed;
      create function world_v2.test_only_guard() returns trigger language plpgsql
        as 'begin return new; end';
      create trigger runtime_admission_requires_season1_simulation before insert
        on world_v2.runtime_opening_admission for each row execute function world_v2.test_only_guard();`);
    expect((await db.query(attachConflicts)).rows).toEqual([
      {
        conflicts: [
          'policy world_v2.opening_seed.season1_490_fixed_seed_read',
          'relation/type world_v2.opening_seed_simulation_source',
          'relation/type world_v2.season1_simulation_permit',
          'role world_v2_season1_490_release',
          'routine world_v2.read_season1_simulation_source(text)',
          'trigger world_v2.runtime_opening_admission.runtime_admission_requires_season1_simulation',
        ].join(', '),
      },
    ]);
  } finally {
    await db.close();
  }
});
