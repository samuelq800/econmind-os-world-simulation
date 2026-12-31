/** OFFLINE TEST_ONLY transport/DOM protocol. Real Chromium/backend evidence is
 * a separate native stage; these responses do not assert an economic commit. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { createOfficeCommandController } from '../../apps/world-web/src/office-command/controller.js';
import { installOfficeCommand } from '../../apps/world-web/src/office-command/view.js';
import { fixedOfficeCommandFixture } from './office-command-fixed-offices-fixture.js';
import { HostDocument, type HostElement } from './trusted-host-dom.js';
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function controller(
  f: ReturnType<typeof fixedOfficeCommandFixture>,
  fetcher = f.fetcher,
) {
  return createOfficeCommandController(f.binding, () => f.binding.view, {
    fetcher,
    requestId: () => f.request.requestId,
  });
}
describe('explicit original-request recovery after a page reload', () => {
  it('accepts the old head for query only after a new controller reads a newer head, with zero resubmission', async () => {
    const f = fixedOfficeCommandFixture('central_bank');
    f.submit('ack');
    const first = controller(f);
    await first.refresh();
    expect(first.stage(f.request)).toBe(true);
    expect(first.review()).toBe(true);
    await first.confirm();
    f.recover('final');
    await first.recoverOriginal();
    expect(first.getState().currentHead?.worldVersion).toBe('3');
    first.disconnect();
    const fresh = controller(f);
    await fresh.refresh();
    expect(fresh.getState().currentHead?.worldVersion).toBe('3');
    const writes = f.calls.filter(
      (c) => c.path === '/v1/office-command',
    ).length;
    expect(fresh.restoreOriginalForRecovery(f.request)).toBe(true);
    expect(fresh.getState()).toMatchObject({
      status: 'UNKNOWN',
      canStage: false,
      canReview: false,
      canConfirm: false,
      canRecover: true,
      intent: { request: { expectedWorldVersion: '2' } },
    });
    expect(
      fresh.stage({
        ...f.request,
        request: { ...f.request.request, expectedWorldVersion: '3' },
      }),
    ).toBe(false);
    expect(fresh.review()).toBe(false);
    await fresh.confirm();
    await fresh.recoverOriginal();
    expect(fresh.getState()).toMatchObject({
      status: 'FINAL_VERIFIED',
      receipt: { outcome: 'COMMITTED' },
      currentHead: { worldVersion: '3' },
      canConfirm: false,
    });
    expect(f.calls.filter((c) => c.path === '/v1/office-command')).toHaveLength(
      writes,
    );
    const recovered = f.calls
      .filter((c) => c.path === '/v1/command-recovery')
      .at(-1)!.body as { request: { originalRequest: unknown } };
    expect(recovered.request.originalRequest).toEqual(f.request);
  });
  it('recovers an explicit original with no previously obtained fingerprint, and never enables submit when the server reports pending', async () => {
    const f = fixedOfficeCommandFixture('trade'),
      c = controller(f);
    expect(c.restoreOriginalForRecovery(f.request)).toBe(true);
    expect(f.calls).toHaveLength(0);
    await c.recoverOriginal();
    expect(c.getState()).toMatchObject({
      status: 'QUEUE_ACK',
      canConfirm: false,
      canStage: false,
      canRecover: true,
    });
    const request = f.calls.find((r) => r.path === '/v1/command-recovery')!.body
      .request as Record<string, unknown>;
    expect(request).not.toHaveProperty('knownCommandFingerprint');
    expect(request.originalRequest).toEqual(f.request);
    await c.confirm();
    expect(f.calls.some((r) => r.path === '/v1/office-command')).toBe(false);
  });
  it('recovers FINAL without a successful current page and retains the receipt when readback remains unavailable', async () => {
    const f = fixedOfficeCommandFixture('trade'),
      c = controller(f);
    f.read('unavailable');
    f.recover('final');
    await c.refresh();
    expect(c.getState()).toMatchObject({
      status: 'UNAVAILABLE',
      currentHead: null,
      runtimePage: null,
    });
    expect(c.restoreOriginalForRecovery(f.request)).toBe(true);
    await c.recoverOriginal();
    expect(c.getState()).toMatchObject({
      status: 'UNAVAILABLE',
      receipt: { outcome: 'COMMITTED', commandId: f.request.request.commandId },
      currentHead: null,
      runtimePage: null,
      canStage: false,
      canConfirm: false,
      completion: false,
    });
    await c.confirm();
    expect(
      f.calls.filter((r) => r.path === '/v1/command-recovery'),
    ).toHaveLength(1);
    expect(f.calls.some((r) => r.path === '/v1/office-command')).toBe(false);
  });
  it('rejects foreign World/country/office/family and future head without querying or changing into a submit intent', async () => {
    const f = fixedOfficeCommandFixture('trade'),
      c = controller(f);
    await c.refresh();
    const before = f.calls.length;
    for (const patch of [
      { worldId: 'WORLD_OTHER' },
      { countryId: 'COUNTRY_OTHER' },
      { officeId: 'CENTRAL_BANK', commandType: 'CORE_CENTRAL_BANK_OMO_V1' },
      { commandType: 'CORE_INDUSTRY_FIRST_DAY_WORK_V1' },
      { expectedWorldVersion: '999' },
    ])
      expect(
        c.restoreOriginalForRecovery({
          ...f.request,
          request: { ...f.request.request, ...patch },
        }),
      ).toBe(false);
    expect(f.calls).toHaveLength(before);
    expect(c.getState().intent).toBeNull();
    f.invalidate();
    expect(c.restoreOriginalForRecovery(f.request)).toBe(false);
    expect(c.getState()).toMatchObject({
      status: 'MISSING',
      canRestoreOriginal: false,
      intent: null,
    });
  });
  it('clears private original/receipt/pages on real transport 403 and cannot confirm afterward', async () => {
    const f = fixedOfficeCommandFixture('trade'),
      c = controller(f, async (input, init) =>
        new URL(String(input)).pathname === '/v1/command-recovery'
          ? Response.json({ error: { code: 'FORBIDDEN' } }, { status: 403 })
          : f.fetcher(input, init),
      );
    await c.refresh();
    expect(c.restoreOriginalForRecovery(f.request)).toBe(true);
    await c.recoverOriginal();
    expect(c.getState()).toMatchObject({
      status: 'DENIED',
      intent: null,
      receipt: null,
      runtimePage: null,
      runParametersPage: null,
      canRestoreOriginal: false,
      canStage: false,
      canConfirm: false,
    });
    await c.confirm();
    expect(f.calls.some((r) => r.path === '/v1/office-command')).toBe(false);
  });
  it('exposes a distinct recovery-only button in the shipped drawer without stage/review/confirm', async () => {
    vi.stubGlobal(
      'MutationObserver',
      class {
        observe() {}
      },
    );
    const f = fixedOfficeCommandFixture('trade');
    f.recover('final');
    const doc = new HostDocument('trade');
    const api = installOfficeCommand(
      doc as unknown as Document,
      { addEventListener() {} } as unknown as Window,
      (b, view) =>
        createOfficeCommandController(b, view, {
          fetcher: f.fetcher,
          requestId: () => f.request.requestId,
        }),
    );
    api.connect(f.binding);
    doc.tools
      .all()
      .find((e) => Object.hasOwn(e.dataset, 'officeCommandEntry'))!
      .click();
    const dialog = doc.root
        .all()
        .find((e) => Object.hasOwn(e.dataset, 'officeCommandDialog'))!,
      find = (key: string) =>
        dialog.all().find((e) => e.dataset.officeCommandAction === key)!;
    const draft = dialog
      .all()
      .find((e) =>
        Object.hasOwn(e.dataset, 'officeCommandDraft'),
      )! as HostElement & { value: string };
    draft.value = JSON.stringify(f.request);
    expect(draft.disabled).toBe(false);
    find('restore').click();
    expect(api.getState()).toMatchObject({
      status: 'UNKNOWN',
      canConfirm: false,
      canStage: false,
    });
    expect(find('confirm').disabled).toBe(true);
    expect(f.calls).toHaveLength(0);
    find('recover').click();
    await expect.poll(() => api.getState().status).toBe('FINAL_VERIFIED');
    expect(f.calls.some((r) => r.path === '/v1/office-command')).toBe(false);
    f.invalidate();
    expect(api.getState().intent).toBeNull();
    expect(doc.root.textContent).not.toContain(f.request.request.commandId);
  });
});

describe('read-only retries after an acknowledged budget command', () => {
  async function start(
    failures: number,
    status = 503,
    code = 'UPSTREAM_UNAVAILABLE',
    retryable = true,
    mismatched = false,
  ) {
    vi.useFakeTimers();
    const f = fixedOfficeCommandFixture('finance');
    f.read('empty');
    f.submit('ack');
    f.recover('final');
    const originals: unknown[] = [];
    const c = controller(f, async (input, init) => {
      if (new URL(String(input)).pathname === '/v1/command-recovery') {
        const body = JSON.parse(String(init?.body)) as {
          requestId: string;
          request: { originalRequest: unknown };
        };
        originals.push(body.request.originalRequest);
        if (originals.length <= failures)
          return Response.json(
            {
              schemaVersion: 'world-command-recovery-v1',
              requestId: mismatched
                ? '22222222-2222-4222-8222-222222222222'
                : body.requestId,
              ok: false,
              error: { code, retryable },
            },
            { status },
          );
      }
      return f.fetcher(input, init);
    });
    await c.refresh();
    expect(c.stage(f.request)).toBe(true);
    expect(c.review()).toBe(true);
    const confirmed = c.confirm();
    return { f, c, originals, confirmed };
  }

  it('keeps the same original and the scheduled delay when the world advances during recovery', async () => {
    const { f, c, originals, confirmed } = await start(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(c.getState()).toMatchObject({
      status: 'QUEUE_ACK',
      code: 'UPSTREAM_UNAVAILABLE',
      receipt: null,
      canConfirm: false,
    });
    await vi.advanceTimersByTimeAsync(849);
    expect(originals).toEqual([f.request]);
    await vi.advanceTimersByTimeAsync(1);
    await confirmed;
    expect(originals).toEqual([f.request, f.request]);
    expect(c.getState()).toMatchObject({
      status: 'FINAL_VERIFIED',
      currentHead: { worldVersion: '3' },
      receipt: { outcome: 'COMMITTED' },
      completion: false,
    });
    expect(
      f.calls.filter(({ path }) => path === '/v1/office-command'),
    ).toHaveLength(1);
    c.disconnect();
  });

  it('spends only the four existing attempts and leaves manual lookup available', async () => {
    const { f, c, originals, confirmed } = await start(4);
    await vi.advanceTimersByTimeAsync(60_000);
    await confirmed;
    expect(originals).toHaveLength(4);
    expect(c.getState()).toMatchObject({
      status: 'QUEUE_ACK',
      code: 'UPSTREAM_UNAVAILABLE',
      receipt: null,
      canRecover: true,
      canConfirm: false,
    });
    await c.recoverOriginal();
    expect(originals).toHaveLength(5);
    expect(c.getState().status).toBe('FINAL_VERIFIED');
    expect(
      f.calls.filter(({ path }) => path === '/v1/office-command'),
    ).toHaveLength(1);
    c.disconnect();
  });

  it.each([
    [503, 'UPSTREAM_UNAVAILABLE', false, false],
    [503, 'SOURCE_UNAVAILABLE', true, false],
    [502, 'UPSTREAM_UNAVAILABLE', true, false],
    [503, 'UPSTREAM_UNAVAILABLE', true, true],
  ] as const)(
    'stops on %i %s retryable=%s mismatched=%s',
    async (status, code, retryable, mismatched) => {
      const { f, c, originals, confirmed } = await start(
        1,
        status,
        code,
        retryable,
        mismatched,
      );
      await vi.advanceTimersByTimeAsync(10_000);
      await confirmed;
      expect(originals).toHaveLength(1);
      expect(c.getState()).toMatchObject({
        status: 'QUEUE_ACK',
        receipt: null,
        canConfirm: false,
        canRecover: true,
      });
      expect(
        f.calls.filter(({ path }) => path === '/v1/office-command'),
      ).toHaveLength(1);
      c.disconnect();
    },
  );

  it('stops immediately when the view is invalidated during the wait', async () => {
    const { f, c, originals, confirmed } = await start(1);
    await vi.advanceTimersByTimeAsync(500);
    f.invalidate();
    await vi.advanceTimersByTimeAsync(10_000);
    await confirmed;
    expect(originals).toHaveLength(1);
    expect(c.getState()).toMatchObject({
      receipt: null,
      canConfirm: false,
      canRecover: false,
    });
    expect(
      f.calls.filter(({ path }) => path === '/v1/office-command'),
    ).toHaveLength(1);
  });
});

it('refreshes the authorized page from the FINAL button without resubmitting or requerying a verified receipt', async () => {
  const f = fixedOfficeCommandFixture('central_bank');
  const c = controller(f);
  f.submit('ack');
  await c.refresh();
  expect(c.stage(f.request)).toBe(true);
  expect(c.review()).toBe(true);
  await c.confirm();
  f.recover('final');
  f.read('unavailable');
  await c.lookupAndRefresh();
  const { receipt } = c.getState();
  expect(c.getState()).toMatchObject({
    status: 'UNAVAILABLE',
    receipt: { outcome: 'COMMITTED' },
    currentHead: null,
    canLookupFinal: true,
    canConfirm: false,
  });
  const previous = f.calls.length;
  f.read('page');
  await c.lookupAndRefresh();
  expect(f.calls.slice(previous).map(({ path }) => path)).toEqual([
    '/v1/postwar-office-runtime',
  ]);
  expect(c.getState()).toMatchObject({
    status: 'FINAL_VERIFIED',
    receipt,
    currentHead: { worldVersion: '3' },
    completion: false,
    canConfirm: false,
  });
  expect(
    f.calls.filter(({ path }) => path === '/v1/office-command'),
  ).toHaveLength(1);
  expect(
    f.calls.filter(({ path }) => path === '/v1/command-recovery'),
  ).toHaveLength(1);
  c.disconnect();
});
