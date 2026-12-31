import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import * as Dist from '@econmind/core';
import * as C from '../../packages/core/src/index.js';
import * as opening from '../../packages/core/src/opening/opening-seed.js';
import { createBeneficialHousingRentChildCoreFixture } from '../support/beneficial-housing-rent-child-test-only.js';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const generate = C.reclassifyBeneficialHousingSeedFamily;

// The independent fixture uses the original single-country path. Parse its
// canonical parent into this Core instance so the real replays can be observed.
function family(size: 1 | 2) {
  const original = createBeneficialHousingRentChildCoreFixture(size);
  const parent = C.parseOpeningSeed(
    JSON.parse(Dist.canonicalSerialize(original.parent)),
    sha,
  );
  const countries = original.receipts.map((r) => ({
    allocationId: r.allocationId,
    policyRef: r.policyRef,
    sourcePopulationRef: r.sourcePopulationRef,
    countryId: r.countryId,
    householdEntityId: r.householdEntityId,
    parentAccountId: r.originalAccount.accountId,
    regions: r.regions,
    groups: r.groups.map((group) => ({ ...group })),
    pools: r.pools,
    leases: r.leases,
  }));
  return { parent, countries, original };
}

describe('beneficial housing generation against a single immutable parent', () => {
  it.each([1, 2] as const)(
    'replays one parent and each of %i genuine children with byte-identical results',
    (count) => {
      const { parent, countries, original } = family(count);
      const replay = vi.spyOn(opening, 'rebuildV08LedgersFromLineage');
      try {
        const result = generate(parent, countries, sha);
        expect(
          replay.mock.calls.map(([input]) => input.seed.fingerprint),
        ).toEqual([
          parent.fingerprint,
          ...original.receipts.map((r) => r.childSeedFingerprint),
        ]);
        expect(C.canonicalSerialize(result.seed)).toBe(
          Dist.canonicalSerialize(original.seed),
        );
        expect(C.canonicalSerialize(result.receipts)).toBe(
          Dist.canonicalSerialize(original.receipts),
        );
        expect(Object.isFrozen(result.receipts)).toBe(true);
        expect(
          C.verifyBeneficialHousingReclassificationFamily(
            parent,
            result.seed,
            result.receipts,
            sha,
          ),
        ).toEqual(result.receipts);
      } finally {
        replay.mockRestore();
      }
    },
  );

  it('keeps later country inputs stable across nested generation and digest callbacks', () => {
    const outer = family(2),
      inner = family(1);
    let nested = false;
    const result = generate(outer.parent, outer.countries, (s) => {
      if (!nested) {
        nested = true;
        outer.countries[1]!.groups[0]!.households = '99';
        expect(
          generate(inner.parent, inner.countries, sha).seed.fingerprint,
        ).toBe(inner.original.seed.fingerprint);
      }
      return sha(s);
    });
    expect(nested).toBe(true);
    expect(result.seed.fingerprint).toBe(outer.original.seed.fingerprint);
    expect(result.receipts).toEqual(outer.original.receipts);
  });

  it('rejects unbound parents, repeated countries and a bad second allocation without retaining a partial result', () => {
    const { parent, countries, original } = family(2);
    const first = countries[0]!,
      second = countries[1]!;
    expect(() => generate({ ...parent }, countries, sha)).toThrow(
      'genuine family opening parent',
    );
    expect(() => generate(parent, [], sha)).toThrow('finite country family');
    expect(() => generate(parent, Array(71).fill(first), sha)).toThrow(
      'finite country family',
    );
    const foreign = { ...first, seed: family(1).parent };
    expect(() => generate(parent, [foreign], sha)).toThrow('single-parent');
    expect(() => generate(parent, [first, first], sha)).toThrow(
      'single-parent',
    );
    expect(() =>
      generate(
        parent,
        [first, { ...second, parentAccountId: first.parentAccountId }],
        sha,
      ),
    ).toThrow('actual positive household bank-deposit');
    const retried = generate(parent, [second, first], sha);
    expect(retried.seed.fingerprint).toBe(original.seed.fingerprint);
    expect(retried.receipts).toEqual([...original.receipts].reverse());
  });
});
