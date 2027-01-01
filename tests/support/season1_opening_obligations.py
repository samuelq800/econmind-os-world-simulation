"""Cross-check the pinned opening after verification by the rent archive reader.

The counts are historical source coverage. No independent command, payment,
contract, current balance or production admission can be derived from them.
"""

import json
from collections import defaultdict
from decimal import Decimal, localcontext
from hashlib import sha256

PLANS = 'parent/source-package/artifacts/world-balanced-candidate-v1/data/trade-plans.json'
OPERATING = 'SOURCE_POSTWAR_OPERATING_V1'
DAY = 86_400_000


def require(ok, reason):
    if not ok:
        raise ValueError('OPENING_ORIGINALS_' + reason)


def unique(rows, field):
    by_id = {row[field]: row for row in rows}
    require(len(by_id) == len(rows) and all(by_id), 'DUPLICATE_' + field)
    return by_id


def review_plans(archive):
    require(archive.namelist().count(PLANS) == 1, 'TRADE_PLAN_ENTRY')
    require(archive.getinfo(PLANS).file_size == 520880, 'TRADE_PLAN_BYTES')
    raw = archive.read(PLANS)
    require(sha256(raw).hexdigest() ==
            'c3c8c74dc81d13c0115fd1b5fff1b6f886fd79b3b6ba60b9659b126b0db928cd',
            'TRADE_PLAN_DIGEST')
    plans = unique(json.loads(raw), 'id')
    require(len(plans) == 641 and all(
        p['status'] == 'UNSIGNED_CAPACITY_AND_TRADE_PLAN' for p in plans.values()
    ), 'TRADE_PLANS_ONLY')
    return len(plans)


def review_obligations(facts, inputs, regions):
    funding = unique(facts['funding'], 'fundingId')
    accounts = unique(inputs['fundingAccounts'], 'accountRef')
    obligations = unique(facts['obligations'], 'obligationId')
    events = unique(facts['events'], 'obligationId')
    unique(facts['events'], 'eventId')
    require(events.keys() == obligations.keys(), 'INITIAL_EVENTS')
    totals = defaultdict(Decimal)
    countries = defaultdict(set)
    with localcontext() as context:
        context.prec = 120
        for ref, o in obligations.items():
            country = regions[o['regionId']]['countryId']
            countries[o['kind']].add(country)
            event, fund = events[ref], funding[o['fundingId']]
            account = accounts[fund['accountId']]
            require(o['state'] == 'OPEN_UNPAID' and
                    event['state'] == 'INITIAL_OPEN' and
                    o['dueSimDay'] == event['dueSimDay'], 'OBLIGATION_EVENT')
            require(country == fund['countryId'] == account['countryId'] and
                    o['currency'] == fund['currency'] == account['currency'] and
                    o['payerEntityId'] == fund['payerEntityId'] == account['payerEntityId'],
                    'PAYER_SCOPE')
            if o['kind'] == 'WELFARE':
                require(account['payerRole'] == 'GOV' and
                        account['accountClass'] == 'TGA_ASSET', 'WELFARE_SOURCE')
            amount = Decimal(o['amount'])
            require(amount > 0 and amount == Decimal(o['unitAmount']) * int(o['units']),
                    'OBLIGATION_AMOUNT')
            totals[o['fundingId']] += amount
        for ref, total in totals.items():
            fund = funding[ref]
            available = accounts[fund['accountId']]['availableAmount']
            require(total <= Decimal(fund['ceilingAmount']) <= Decimal(available),
                    'OPENING_FUNDING_CEILING')
    require(len(totals) == len(funding) == len(accounts) == 140, 'FUNDING_COVERAGE')
    used = set()
    positions = unique(facts['positions'], 'positionId')
    for p in positions.values():
        ref = p['wageObligationId']
        wage = obligations[ref]
        require(ref not in used and wage['kind'] == 'WAGE' and
                p['regionId'] == wage['regionId'] and
                p['employerId'] == wage['payerEntityId'] and
                p['filledCount'] == wage['coveredCount'], 'WAGE_POSITION')
        require(wage['basis'] == 'FIRST_DAY_AGGREGATE_RESERVATION_NOT_ACCRUED' and
                wage['periodDays'] == wage['dueSimDay'] == '1' and
                wage['accruedAtOpening'] == '0', 'WAGE_RESERVATION')
        used.add(ref)
    welfare = 0
    for s in unique(facts['services'], 'serviceId').values():
        if s['kind'] != 'WELFARE':
            continue
        require(len(s['obligationIds']) == 1, 'WELFARE_LINK')
        ref = s['obligationIds'][0]
        due = obligations[ref]
        require(ref not in used and due['kind'] == 'WELFARE' and
                s['regionId'] == due['regionId'] and s['measureUnit'] == 'PERSON' and
                int(s['allocatedCount']) >= int(due['units']) and
                due['periodDays'] == due['dueSimDay'] == '30', 'WELFARE_SCHEDULE')
        used.add(ref)
        welfare += 1
    require(used == set(obligations) and len(positions) == 6366 and
            welfare == 1098, 'ORPHAN_OBLIGATION')
    represented = {r['countryId'] for r in regions.values()}
    require(countries['WAGE'] == countries['WELFARE'] == represented, 'COUNTRY_COVERAGE')
    return {'firstDayWageReservations': len(positions),
            'initialWelfareSchedules': welfare, 'linkedOpeningEvents': len(events),
            'fundingCeilings': len(totals)}


def review_housing(facts, regions, receipts):
    housing = unique(facts['housing'], 'housingCohortId')
    linked = set()
    private = public = 0
    for r in receipts:
        leases = defaultdict(list)
        for lease in r['leases']:
            require(lease['periodTicks'] == str(DAY), 'RENT_PERIOD')
            leases[lease['tenantGroupId']].append(lease)
        for g in r['groups']:
            group = g['groupId']
            h = housing[group]
            require(group not in linked and
                    regions[h['regionId']]['countryId'] == r['countryId'] and
                    h['regionId'] == g['locationId'] and
                    h['households'] == g['households'] and
                    h['startHouseholdOrdinal'] == g['firstHouseholdOrdinal'],
                    'HOUSING_GROUP')
            linked.add(group)
            terms = leases.pop(group, [])
            if h['tenure'] != 'RENTAL':
                require(not terms and g['role'] in ('OWNER_OCCUPIER', 'DISPLACED'),
                        'NON_RENTER')
                continue
            require(h['rentState'] == 'RULE_ONLY_NOT_CONTRACT' and
                    h['rentObligationId'] is None, 'PARENT_RENT_SCOPE')
            if g['role'] == 'PUBLIC_RENTER':
                require(not terms and h['tenantEntityId'] != h['landlordEntityId'],
                        'PUBLIC_RULE_NOT_PRIVATE_LEASE')
                public += 1
                continue
            require(g['role'] == 'PRIVATE_RENTER' and
                    h['tenantEntityId'] == h['landlordEntityId'] and
                    all(t['genesisRightsRef'] == h['rentRuleReference'] and
                        t['households'] == h['households'] for t in terms),
                    'PRIVATE_RIGHTS')
            require(sorted((int(t['startTick']), int(t['endTick'])) for t in terms)
                    == [(1, 1 + 359 * DAY), (1 + 359 * DAY, 1 + 360 * DAY)],
                    'PRIVATE_LEASE_WINDOWS')
            private += 1
        require(not leases, 'UNBOUND_LEASE')
    require(linked == set(housing) and private == public == 122, 'HOUSING_COVERAGE')
    return {'privateLeasePairs': private, 'publicRuleOnlyGroups': public}


def review_business_originals(parent, source, receipts, unsigned_plans):
    require(source['sourceId'] == OPERATING, 'OPERATING_SOURCE')
    data = json.loads(source['canonicalPayload'])
    carrier = data['carrier']
    # The caller has already checked the exact immutable archive, parent,
    # child, receipt bytes and canonical seed fingerprints. Reuse that read.
    require(carrier['worldId'] == parent['worldId'] and
            carrier['openingSimDay'] == '0', 'OPENING_SCOPE')
    documents = unique(carrier['documents'], 'documentId')
    require(len(documents) == 99 and all(
        sha256(d['bytes'].encode()).hexdigest() == d['sha256']
        for d in documents.values()), 'DOCUMENT_DIGEST')
    social = carrier['socialEmployment']
    require(social['inputs']['seedId'] == parent['seedId'] and
            not social['state']['plans'] and not social['state']['appliedOperations'],
            'OPENING_EMPLOYMENT_SCOPE')
    facts = carrier['facts']
    regions = unique(facts['regions'], 'regionId')
    countries = {r['countryId'] for r in regions.values()}
    require(len(regions) == 122 and len(countries) == 70 and
            countries == set(unique(receipts, 'countryId')), 'REGIONS')
    return {
        'classification': 'H0_SOURCE_REVIEW_ONLY',
        'documents': len(documents), 'countries': len(countries), 'regions': len(regions),
        **review_obligations(facts, social['inputs'], regions),
        **review_housing(facts, regions, receipts),
        'unsignedPlans': unsigned_plans, 'actualTrades': 'UNKNOWN',
        'runtimeBusinessAcceptance': 'NOT_ASSESSED',
    }
