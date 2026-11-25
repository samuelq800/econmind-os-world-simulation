import { expect, it } from 'vitest';
import { registeredFinalCommandOrigin } from '../../tools/office-connection/registered-final-command-origin.mjs';

const fixture = 'https://pages-test.example';
const player = 'https://worldplay.test:45443';
const viewer = 'https://readonly.example';
const config = { routeOptions: { allowedOrigins: [fixture, player, viewer] } };

it('retains the original command fixture unless a player origin was pinned', () => {
  expect(registeredFinalCommandOrigin(config)).toBe(fixture);
  expect(registeredFinalCommandOrigin(config, player)).toBe(player);
});

it.each([
  viewer + '/dashboard',
  'https://unreviewed.example',
  'http://worldplay.test:45443',
])(
  'rejects a player command origin outside the exact reviewed HTTPS origins: %s',
  (origin) => {
    expect(() => registeredFinalCommandOrigin(config, origin)).toThrow();
  },
);
