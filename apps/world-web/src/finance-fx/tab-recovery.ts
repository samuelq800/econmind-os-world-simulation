import {
  POSTWAR_DAY_ONE_TREASURY_FX_PAYLOAD_SCHEMA,
  POSTWAR_DAY_ONE_TREASURY_FX_SPOT_COMMAND,
} from '@econmind/core/postwar-day-one-fx-command-contract';
import type { AuthenticatedOfficeCommandRequestDto } from '@econmind/core/authenticated-office-command-contract';
import {
  canonicalId,
  row,
  type ProductionReadConfig,
} from '../production-read/contract.js';
import { exactKeys, parseOfficeIntent } from '../office-command/contract.js';

/** FX recovery requires the exact original public intent. Keep one in this tab,
 * scoped to the authenticated seat; it is never used to stage/submit or display a final. */
export function createFxTabRecovery(host: Window, read: ProductionReadConfig) {
  if (read.identity.officeId !== 'FINANCE') return null;
  const { authSubjectId, countryId, officeId, worldId } = read.identity;
  const key = JSON.stringify([
    'econmind.fx-recovery.v1',
    worldId,
    read.world.seedRef,
    read.world.contentHash,
    read.world.admissionRef,
    authSubjectId,
    countryId,
    officeId,
    read.seatRef,
    read.identity.authorizationRevision,
  ]);
  let last: AuthenticatedOfficeCommandRequestDto | null = null;
  function checked(value: unknown) {
    const dto = parseOfficeIntent(value, read);
    if (
      !dto ||
      dto.request.commandType !== POSTWAR_DAY_ONE_TREASURY_FX_SPOT_COMMAND
    )
      return null;
    const p = row(dto.request.payload);
    if (
      !p ||
      !exactKeys(p, [
        'schemaVersion',
        'quoteRef',
        'expectedQuoteSha256',
        'payerTreasuryAccountId',
        'payerGcuAccountId',
        'dealerGcuAccountId',
        'localCurrency',
        'localAmount',
      ]) ||
      p.schemaVersion !== POSTWAR_DAY_ONE_TREASURY_FX_PAYLOAD_SCHEMA ||
      ![
        p.quoteRef,
        p.payerTreasuryAccountId,
        p.payerGcuAccountId,
        p.dealerGcuAccountId,
      ].every(canonicalId) ||
      typeof p.expectedQuoteSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(p.expectedQuoteSha256) ||
      typeof p.localCurrency !== 'string' ||
      !/^[A-Z]{3}$/u.test(p.localCurrency) ||
      typeof p.localAmount !== 'string' ||
      p.localAmount.length > 128 ||
      !/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,24})?$/u.test(p.localAmount) ||
      /^0(?:\.0+)?$/u.test(p.localAmount)
    )
      return null;
    return dto;
  }
  function clear() {
    last = null;
    try {
      host.sessionStorage.removeItem(key);
    } catch {
      /* Optional tab storage. */
    }
  }
  try {
    const raw = host.sessionStorage.getItem(key);
    if (raw !== null) {
      last = raw.length <= 16384 ? checked(JSON.parse(raw)) : null;
      if (!last) clear();
    }
  } catch {
    clear();
  }
  return {
    original: () => last,
    remember(intent: AuthenticatedOfficeCommandRequestDto) {
      if (
        last?.request.commandId === intent.request.commandId ||
        intent.request.commandType !== POSTWAR_DAY_ONE_TREASURY_FX_SPOT_COMMAND
      )
        return;
      const dto = checked(intent);
      if (!dto) return;
      try {
        host.sessionStorage.setItem(key, JSON.stringify(dto));
        last = dto;
      } catch {
        /* Storage can be disabled; normal command handling continues. */
      }
    },
    clear,
  };
}
