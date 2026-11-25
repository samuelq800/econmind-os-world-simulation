import { describe, expect, it, vi } from 'vitest';
import { createSameOriginPlayerSeat } from '../../apps/world-web/src/trusted-host/same-origin-player.js';
import { type installFormalSessionAdapter } from '../../apps/world-web/src/trusted-host/formal-session-adapter.js';
import { HostDocument } from './trusted-host-dom.js';

function fixture(parentOrigin = 'https://play.example.test') {
  const origin = 'https://play.example.test';
  const subject = '12345678-0000-4000-8000-000000000001';
  const countryId = 'COUNTRY_01';
  const officeId = 'FINANCE';
  const world = {
    worldId: 'WORLD',
    seedRef: 'SEED',
    admissionRef: 'ADMISSION',
    contentHash: 'sha256:' + 'a'.repeat(64),
    minimumWorldVersion: '0',
  };
  const auth = {
    currentSession: () => ({
      subject,
      sessionRef: 'SESSION',
      expiresAtEpochSeconds: Math.floor(Date.now() / 1000) + 300,
    }),
    getAccessToken: async () => 'TEST_ONLY_SESSION',
    subscribe: () => () => undefined,
  };
  const receipt = {
    schemaVersion: 'world-current-seat-v1',
    ok: true,
    session: { authSubjectId: subject },
    world,
    bindings: [
      {
        seatState: 'ACTIVE',
        identity: {
          authSubjectId: subject,
          countryId,
          officeId,
          classification: 'OFFICE_PRIVATE',
        },
      },
    ],
  };
  const fetch = vi.fn(async () => Response.json(receipt));
  const window = {
    location: new URL(origin),
    parent: { location: new URL(parentOrigin) },
    document: new HostDocument('finance'),
    fetch,
  } as unknown as Window;
  const configure = vi.fn<
    ReturnType<typeof installFormalSessionAdapter>['configure']
  >(() => true);
  const bindCurrentView = vi.fn(async () => true);
  const openCurrentPage = vi.fn(async () => true);
  const player = createSameOriginPlayerSeat(
    window,
    { configure, bindCurrentView },
    { openCurrentPage },
  );
  return {
    origin,
    player,
    selection: {
      auth,
      receipt,
      countryDisplayId: '01',
      countryId,
      officeId,
      deploymentRef: 'DEPLOYMENT',
    },
    configure,
    bindCurrentView,
    openCurrentPage,
    fetch,
  };
}
describe('signed-in same-origin office entry', () => {
  it('re-reads the current seat using the live provider before opening the authorized page', async () => {
    const f = fixture();
    expect(await f.player.bind(f.selection)).toBe(true);
    const config = f.configure.mock.calls[0]![0];
    expect(config.auth).toBe(f.selection.auth);
    expect(config.world).toEqual(f.selection.receipt.world);
    expect(config.targets.read.origin).toBe(f.origin);
    const signal = new AbortController().signal;
    const input = {
      requestId: crypto.randomUUID(),
      subject: f.selection.auth.currentSession().subject,
      view: { countryDisplayId: '01', role: 'finance' as const },
      accessToken: await config.auth.getAccessToken(),
      signal,
    };
    await config.seats.readSeat({ ...input, accessToken: input.accessToken! });
    expect(f.fetch).toHaveBeenCalledWith(
      '/v1/current-seat',
      expect.objectContaining({
        method: 'POST',
        redirect: 'error',
        mode: 'same-origin',
        credentials: 'omit',
        cache: 'no-store',
        body: JSON.stringify({
          schemaVersion: 'world-current-seat-v1',
          requestId: input.requestId,
        }),
        headers: {
          authorization: 'Bearer TEST_ONLY_SESSION',
          'content-type': 'application/json',
        },
        signal,
      }),
    );
    expect(f.openCurrentPage).toHaveBeenCalledTimes(1);
  });
  it('rejects another origin, another subject and a selection missing from the returned seats', async () => {
    const cross = fixture('https://another.example.test');
    expect(await cross.player.bind(cross.selection)).toBe(false);
    expect(cross.configure).not.toHaveBeenCalled();
    const f = fixture();
    expect(
      await f.player.bind({ ...f.selection, countryDisplayId: '02' }),
    ).toBe(false);
    expect(await f.player.bind({ ...f.selection, officeId: 'INDUSTRY' })).toBe(
      false,
    );
    expect(
      await f.player.bind({
        ...f.selection,
        auth: { ...f.selection.auth, currentSession: () => null },
      }),
    ).toBe(false);
    expect(f.configure).not.toHaveBeenCalled();
  });
  it('keeps the drawer closed when the server declines the renewed binding', async () => {
    const f = fixture();
    f.bindCurrentView.mockResolvedValueOnce(false);
    expect(await f.player.bind(f.selection)).toBe(false);
    expect(f.openCurrentPage).not.toHaveBeenCalled();
  });
});
