"""Local regression using the exact historical archive. Never writes its input."""

import argparse
import json
from hashlib import sha256
from pathlib import Path
from unittest import TestCase
from zipfile import ZipFile

from season1_opening_obligations import (
    OPERATING, review_business_originals, review_housing, review_obligations,
    review_plans, unique,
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
        parent = json.loads(z.read('parent/final-seed.json'))
        receipts = json.loads(z.read('child/receipts.json'))
    source = unique(parent['sources'], 'sourceId')[OPERATING]
    scope = review_business_originals(parent, source, receipts, plans)
    checks.assertEqual(scope['actualTrades'], 'UNKNOWN')
    checks.assertEqual(scope['runtimeBusinessAcceptance'], 'NOT_ASSESSED')
    checks.assertEqual(scope['linkedOpeningEvents'], 7464)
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
    print('Archived originals verified. Nine inconsistent in-memory inputs rejected.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, required=True)
    run(parser.parse_args().archive)
