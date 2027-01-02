/** Worker-only projection of the validated H0 carrier. It cannot establish
 * a subsequent payment, current balance, renewal or unspent appropriation. */
import type { PostwarOperatingGenesisView } from '../preparation/postwar-operating-genesis-adoption.js';

/** Keep only original obligation references. Scope and source identity are
 * supplied by the prepared source owner, never an office request payload.
 * A legacy carrier without the required links cannot supply this projection. */
export function projectOpeningWelfareSchedule(
  view: PostwarOperatingGenesisView,
) {
  const { facts, socialEmployment } = view;
  if (!socialEmployment) return null;
  const regions = new Map(facts.regions.map((r) => [r.regionId, r.countryId]));
  const funds = new Map(facts.funding.map((f) => [f.fundingId, f]));
  const accounts = new Map(
    socialEmployment.inputs.fundingAccounts
      .filter((a) => a.payerRole === 'GOV' && a.accountClass === 'TGA_ASSET')
      .map((a) => [a.accountRef, a]),
  );
  const due = new Map(facts.events.map((e) => [e.obligationId, e]));
  const pending = new Map(
    facts.obligations
      .filter((o) => o.kind === 'WELFARE')
      .map((o) => [o.obligationId, o]),
  );
  const rows = [];
  for (const service of facts.services) {
    if (service.kind !== 'WELFARE' || !service.obligationIds.length) continue;
    const countryId = regions.get(service.regionId);
    const id = service.obligationIds[0]!;
    const obligation = pending.get(id);
    const event = due.get(id);
    const funding = obligation && funds.get(obligation.fundingId);
    const account = funding && accounts.get(funding.accountId);
    if (
      !countryId ||
      service.obligationIds.length !== 1 ||
      service.measureUnit !== 'PERSON' ||
      !obligation ||
      !event ||
      !funding ||
      !account ||
      obligation.regionId !== service.regionId ||
      obligation.state !== 'OPEN_UNPAID' ||
      BigInt(obligation.units) > BigInt(service.allocatedCount) ||
      event.state !== 'INITIAL_OPEN' ||
      event.dueSimDay !== obligation.dueSimDay ||
      funding.countryId !== countryId ||
      account.countryId !== countryId ||
      funding.payerEntityId !== obligation.payerEntityId ||
      account.payerEntityId !== obligation.payerEntityId ||
      funding.currency !== obligation.currency ||
      account.currency !== obligation.currency
    )
      return null;
    // The genesis validator has checked exact units x rate, all obligations
    // against the same held ceiling, and one initial due event per obligation.
    rows.push(
      Object.freeze({
        countryId,
        serviceId: service.serviceId,
        openingObligation: obligation,
        initialEventId: event.eventId,
        fundingAccountId: account.accountRef,
      }),
    );
    pending.delete(id);
  }
  if (pending.size) return null;
  return Object.freeze({
    operatingSeedFingerprint: view.seedFingerprint,
    policySha256: view.policySha256,
    outputSha256: view.outputSha256,
    rows: Object.freeze(rows),
  });
}
