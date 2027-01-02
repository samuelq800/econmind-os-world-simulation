"""Local regression using the exact historical archive. Never writes its input."""

import argparse
import json
from hashlib import sha256
from pathlib import Path
from unittest import TestCase
from zipfile import ZipFile

from season1_opening_obligations import (
    OPERATING, review_business_originals, review_housing, review_obligations,
    PLANS, review_h0_funding, review_plan_rows, review_plans, review_trade_inputs,
    unique, verified_documents,
)


def run(archive):
    checks = TestCase()
    with archive.open('rb') as stream:
        digest = sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    checks.assertEqual(digest.hexdigest(),
                       '2101f72431484957742d087070dd434b8c78c09ff994e723ca7e61e6ec52ad72')
    with ZipFile(archive) as z:
        plans = review_plans(z)
        raw_plans = z.read(PLANS)
        gcu = json.loads(z.read('parent/gcu-opening-plan.json'))
        incoming = json.loads(z.read('parent/source-package/incoming-manifest.json'))
        parent = json.loads(z.read('parent/final-seed.json'))
        receipts = json.loads(z.read('child/receipts.json'))
    source = unique(parent['sources'], 'sourceId')[OPERATING]
    scope = review_business_originals(parent, source, receipts, plans)
    checks.assertEqual(scope['actualTrades'], 'UNKNOWN')
    checks.assertEqual(scope['runtimeBusinessAcceptance'], 'NOT_ASSESSED')
    checks.assertEqual(scope['linkedOpeningEvents'], 7464)
    checks.assertEqual(scope['verifiedDocumentDigests'], 99)
    checks.assertEqual(scope['fundingAllocations'], 7708)
    checks.assertEqual(scope['allocationsByKind'], {'PAYROLL': 6366, 'OPERATING': 244, 'WELFARE': 1098})
    checks.assertEqual(scope['socialRegions'], 122)
    checks.assertEqual(scope['socialOpeningCounts'],
                       {'historyEvents': 0, 'financialPostings': 0, 'serviceEvents': 0})
    checks.assertEqual(scope['zeroOpeningRentReceipts'], 70)
    checks.assertEqual(scope['unsignedPlans'], 641)
    checks.assertEqual(scope['tradeEvidence']['zeroTradeBook'], 'NOT_ESTABLISHED')
    for k in ('v21Execution', 'v22BilateralSignatures'):
        checks.assertEqual(scope['tradeEvidence'][k], 'NO_INDEPENDENT_ORIGINAL_IN_REVIEWED_INPUTS')
    for k in ('dailyStageReceipts', 'dailyClosure', 'currentServiceDelivery', 'currentRentCollection'):
        checks.assertEqual(scope[k], 'NOT_ASSESSED')
    carrier = json.loads(source['canonicalPayload'])['carrier']
    facts = carrier['facts']
    inputs = carrier['socialEmployment']['inputs']
    regions = unique(facts['regions'], 'regionId')

    # Replace only the indicated in-memory row. Keep the real files unchanged.
    def changed(rows, row, **patch):
        return [dict(r, **patch) if r is row else r for r in rows]

    def reject(key, row, expected, **patch):
        altered = dict(facts, **{key: changed(facts[key], row, **patch)})
        with checks.assertRaisesRegex(ValueError, expected):
            review_obligations(altered, inputs, regions)

    wage = next(o for o in facts['obligations'] if o['kind'] == 'WAGE')
    welfare = next(s for s in facts['services'] if s['kind'] == 'WELFARE')
    reject('obligations', wage, 'WAGE_RESERVATION', accruedAtOpening='1')
    reject('positions', facts['positions'][0], 'WAGE_POSITION', filledCount='0')
    reject('events', facts['events'][0], 'OBLIGATION_EVENT', state='PAID')
    reject('services', welfare, 'WELFARE_LINK', obligationIds=[])
    reject('funding', facts['funding'][0], 'OPENING_FUNDING_CEILING', ceilingAmount='0')
    reject('funding', facts['funding'][0], 'PAYER_SCOPE', currency='UNKNOWN')
    with checks.assertRaisesRegex(ValueError, 'INITIAL_EVENTS'):
        review_obligations(dict(facts, events=facts['events'][1:]), inputs, regions)

    first = receipts[0]
    private = first['leases'][0]
    public = next(g for g in first['groups'] if g['role'] == 'PUBLIC_RENTER')
    for patch, error in [
        ({'endTick': str(int(private['endTick']) + 1)}, 'PRIVATE_LEASE_WINDOWS'),
        ({'tenantGroupId': public['groupId']}, 'PUBLIC_RULE_NOT_PRIVATE_LEASE'),
    ]:
        # A public rule alone cannot be used to add a private contract.
        leases = (first['leases'] + [dict(private, **patch)] if 'tenantGroupId' in patch
                  else changed(first['leases'], private, **patch))
        with checks.assertRaisesRegex(ValueError, error):
            review_housing(facts, regions, changed(receipts, first, leases=leases))
    with checks.assertRaisesRegex(ValueError, 'H0_RENT'):
        review_housing(facts, regions, changed(receipts, first, rentPaidAtOpening='1'))
    with checks.assertRaisesRegex(ValueError, 'TRADE_REFERENCE'):
        review_trade_inputs(raw_plans + b' ', plans, gcu, incoming)
    with checks.assertRaisesRegex(ValueError, 'TRADE_INPUT_SCOPE'):
        review_trade_inputs(raw_plans, plans, gcu, dict(incoming, ownerRecords=[{}]))
    trade = json.loads(raw_plans)
    for patch in ({'status': 'SIGNED'}, {'execution': {}}, {'signatures': []}):
        with checks.assertRaisesRegex(ValueError, 'TRADE_PLANS_ONLY'):
            review_plan_rows(changed(trade, trade[0], **patch))

    documents = carrier['documents']
    with checks.assertRaisesRegex(ValueError, 'DOCUMENT_DIGEST'):
        verified_documents(changed(documents, documents[0], bytes='{}'))
    docs = unique(documents, 'documentId')
    raw, social, safety = (json.loads(docs[key]['bytes']) for key in
                           ('RAW_FUNDING', 'RAW_SOCIALFINALIZED', 'RAW_PUBLICSAFETY'))

    def reject_funding(reason, funding=raw, services=social, public=safety):
        with checks.assertRaisesRegex(ValueError, reason):
            review_h0_funding(facts, inputs, regions, funding, services, public)

    rows = raw['allocations']
    for kind, patch, reason in [
        ('PAYROLL', {'amount': '0'}, 'ALLOCATION_AMOUNT'),
        ('WELFARE', {'periodDays': '1'}, 'ALLOCATION_SCOPE'),
        ('OPERATING', {'purposeId': 'UNBOUND'}, 'ALLOCATION_PURPOSE'),
    ]:
        row = next(a for a in rows if a['kind'] == kind)
        reject_funding(reason, funding=dict(raw, allocations=changed(rows, row, **patch)))
    reject_funding('DUPLICATE_fundingRef', funding=dict(raw, allocations=rows + rows[:1]))
    ceilings = facts['funding']
    with checks.assertRaisesRegex(ValueError, 'ALLOCATION_CONSERVATION'):
        altered = dict(facts, funding=changed(ceilings, ceilings[0], ceilingAmount='1'))
        review_h0_funding(altered, inputs, regions, raw, social, safety)
    reject_funding('SERVICE_REGIONS', services=dict(social, regions=social['regions'][1:]))
    for key in ('historyEvents', 'financialPostings', 'serviceEvents'):
        reject_funding('H0_HISTORY', services=dict(social, **{key: [{}]}))
    area = social['regions'][0]
    altered = changed(social['regions'], area,
                      healthcare=dict(area['healthcare'], deliveredEpisodesAtGenesis='1'))
    reject_funding('H0_SERVICE', services=dict(social, regions=altered))
    reject_funding('H0_PAYMENT', public=dict(safety, wagesOrBenefitsPaid=True))
    programmes = safety['programmes']
    reject_funding('WELFARE_GRANT', public=dict(
        safety, programmes=changed(programmes, programmes[0], paid='1')))
    print(json.dumps({'archiveSha256': digest.hexdigest(), 'openingOriginals': scope},
                     sort_keys=True, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, required=True)
    run(parser.parse_args().archive)
