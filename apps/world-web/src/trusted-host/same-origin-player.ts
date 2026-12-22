import { officeProjectionRoles } from '../office-projection/model.js';
import {
  canonicalId,
  row,
  validWorldPins,
} from '../production-read/contract.js';
import type { installOfficeCommand } from '../office-command/view.js';
import type {
  FormalAuthProvider,
  installFormalSessionAdapter,
} from './formal-session-adapter.js';

interface PlayerSeatSelection {
  auth: FormalAuthProvider;
  receipt: unknown;
  deploymentRef: string;
  countryId: string;
  countryDisplayId: string;
  officeId: string;
  offerFxReceipt?: (
    read: () => Promise<'COMMITTED' | 'REJECTED' | null>,
  ) => void;
}

function waitForOffice(
  document: Document,
  displayId: string,
  officeId: string,
) {
  function matches() {
    const view = document.querySelector<HTMLElement>('.country-game');
    const role = view?.dataset.office;
    return (
      view?.dataset.country === displayId &&
      role !== undefined &&
      Object.hasOwn(officeProjectionRoles, role) &&
      officeProjectionRoles[role as keyof typeof officeProjectionRoles] ===
        officeId
    );
  }
  if (matches()) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    const observer = new MutationObserver(() => {
      if (matches()) finish(true);
    });
    const timer = setTimeout(() => finish(false), 10000);
    function finish(result: boolean) {
      observer.disconnect();
      clearTimeout(timer);
      resolve(result);
    }
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-country', 'data-office'],
    });
  });
}

/** Only a signed-in, same-origin embedding host supplies its live SDK session.
 * A seat from the menu selects a view; the registered API authorizes it again. */
export function createSameOriginPlayerSeat(
  window: Window,
  formal: Pick<
    ReturnType<typeof installFormalSessionAdapter>,
    'configure' | 'bindCurrentView'
  >,
  office: Pick<ReturnType<typeof installOfficeCommand>, 'openCurrentPage'>,
) {
  return Object.freeze({
    async bind(selection: PlayerSeatSelection): Promise<boolean> {
      try {
        const origin = window.location.origin;
        if (
          window.parent === window ||
          window.parent.location.origin !== origin ||
          window.location.protocol !== 'https:'
        )
          return false;
        const { auth, deploymentRef, countryId, countryDisplayId, officeId } =
          selection;
        const receipt = row(selection.receipt);
        const subject = auth.currentSession()?.subject;
        if (
          !subject ||
          !canonicalId(deploymentRef) ||
          countryId !== 'COUNTRY_' + countryDisplayId ||
          !/^(0[1-9]|[1-6][0-9]|70)$/u.test(countryDisplayId) ||
          receipt?.schemaVersion !== 'world-current-seat-v1' ||
          receipt.ok !== true ||
          row(receipt.session)?.authSubjectId !== subject ||
          !validWorldPins(receipt.world) ||
          !Array.isArray(receipt.bindings) ||
          !receipt.bindings.some((value: unknown) => {
            const entry = row(value),
              id = row(entry?.identity);
            return (
              entry?.seatState === 'ACTIVE' &&
              id?.authSubjectId === subject &&
              id.countryId === countryId &&
              id.officeId === officeId &&
              id.classification === 'OFFICE_PRIVATE'
            );
          }) ||
          !(await waitForOffice(window.document, countryDisplayId, officeId)) ||
          auth.currentSession()?.subject !== subject
        )
          return false;
        const configured = formal.configure({
          auth,
          seats: {
            async readSeat({ requestId, accessToken, signal }) {
              const response = await window.fetch('/v1/current-seat', {
                method: 'POST',
                mode: 'same-origin',
                redirect: 'error',
                cache: 'no-store',
                credentials: 'omit',
                signal,
                headers: {
                  authorization: 'Bearer ' + accessToken,
                  'content-type': 'application/json',
                },
                body: JSON.stringify({
                  schemaVersion: 'world-current-seat-v1',
                  requestId,
                }),
              });
              if (!response.ok) throw new Error('CURRENT_SEAT_UNAVAILABLE');
              return response.json() as Promise<unknown>;
            },
          },
          targets: {
            read: {
              origin,
              deploymentRef,
              projectionPath: '/v1/postwar-office-runtime',
              finalLookupPath: '/v1/final-receipt',
            },
            office: { origin, deploymentRef, path: '/v1/office-command' },
          },
          world: receipt.world,
          countryIdsByDisplayId: { [countryDisplayId]: countryId },
        });
        return (
          configured &&
          (await formal.bindCurrentView()) &&
          (await office.openCurrentPage(
            officeId === 'FINANCE' ? selection.offerFxReceipt : undefined,
          ))
        );
      } catch {
        return false;
      }
    },
  });
}

declare global {
  interface Window {
    EconMindPlayerSeat?: ReturnType<typeof createSameOriginPlayerSeat>;
  }
}
