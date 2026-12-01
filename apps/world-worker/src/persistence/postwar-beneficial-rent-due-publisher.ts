import {
  isPostwarBeneficialHousingRentRuntime,
  type PostwarBeneficialHousingRentRuntime,
} from './postwar-beneficial-housing-rent-runtime.js';
import { invalidBeneficialRentSource as invalid } from './postgres-postwar-beneficial-housing-rent-originals.js';

export interface RegisteredRentDueSelector {
  readonly environment: 'ci' | 'local';
  readonly worldId: string;
  readonly countryId: string;
  readonly leaseId: string;
  readonly periodIndex: string;
  readonly commandId: string;
}

export interface RegisteredRentQueueResult {
  readonly commandId: string;
  readonly status: 'ENQUEUED' | 'PENDING' | 'CLAIMED' | 'FINALIZED';
}

/** Only a previously registered test original can be put on the economic FIFO. */
export async function publishPostwarBeneficialRentDue({
  runtime,
  ...selector
}: RegisteredRentDueSelector & {
  readonly runtime: Readonly<PostwarBeneficialHousingRentRuntime>;
}): Promise<Readonly<RegisteredRentQueueResult>> {
  if (!isPostwarBeneficialHousingRentRuntime(runtime))
    invalid('GENUINE_LIVE_RENT_RUNTIME_REQUIRED');
  return runtime.publishRegisteredDue(Object.freeze(selector));
}
