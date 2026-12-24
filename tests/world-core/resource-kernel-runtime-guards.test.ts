import { describe, expect, it } from 'vitest';

import {
  transitionResourceLayer,
  transferStrategicInventory,
} from '../../packages/core/src/engine-kernels/resources-energy-production.js';

const q = (amount: string) => ({ amount, unit: 'tonne' });
const layers = {
  undiscovered: q('10'),
  discovered: q('5'),
  recoverable: q('3'),
  developed: q('2'),
  extractedCumulative: q('0'),
};
const buckets = {
  usable: q('10'),
  strategic: q('5'),
  reservedForContract: q('3'),
  inTransit: q('2'),
};

describe('resource and strategic inventory runtime discriminants', () => {
  it('rejects coercible and inherited resource layer keys before moving stock', () => {
    let coerced = 0;
    const coercible = {
      toString() {
        coerced++;
        return 'UNDISCOVERED';
      },
    };
    const invalid = [
      ['UNDISCOVERED'],
      coercible,
      null,
      undefined,
      '__proto__',
      'constructor',
      Symbol('UNDISCOVERED'),
      1,
    ];
    for (const from of invalid) {
      expect(() =>
        transitionResourceLayer({
          initialEndowment: q('20'),
          layers,
          from: from as Parameters<typeof transitionResourceLayer>[0]['from'],
          to: 'DISCOVERED',
          amount: q('1'),
        }),
      ).toThrow('one documented lifecycle step');
    }
    expect(coerced).toBe(0);
    expect(() =>
      transitionResourceLayer({
        initialEndowment: q('20'),
        layers,
        from: 'UNDISCOVERED',
        to: ['DISCOVERED'] as unknown as 'DISCOVERED',
        amount: q('1'),
      }),
    ).toThrow('one documented lifecycle step');
    expect(
      transitionResourceLayer({
        initialEndowment: q('20'),
        layers,
        from: 'UNDISCOVERED',
        to: 'DISCOVERED',
        amount: q('1'),
      }),
    ).toEqual({ ...layers, undiscovered: q('9'), discovered: q('6') });
    expect(layers.undiscovered).toEqual(q('10'));
  });

  it('rejects unknown strategic directions instead of treating them as RELEASE', () => {
    for (const direction of ['WRONG', null, undefined, ['ACCUMULATE'], {}, 1]) {
      expect(() =>
        transferStrategicInventory({
          buckets,
          direction: direction as Parameters<
            typeof transferStrategicInventory
          >[0]['direction'],
          amount: q('1'),
        }),
      ).toThrow('Strategic inventory direction must be ACCUMULATE or RELEASE');
    }
    expect(
      transferStrategicInventory({
        buckets,
        direction: 'ACCUMULATE',
        amount: q('1'),
      }),
    ).toEqual({ ...buckets, usable: q('9'), strategic: q('6') });
    expect(
      transferStrategicInventory({
        buckets,
        direction: 'RELEASE',
        amount: q('1'),
      }),
    ).toEqual({ ...buckets, usable: q('11'), strategic: q('4') });
    expect(buckets.strategic).toEqual(q('5'));
  });
});
