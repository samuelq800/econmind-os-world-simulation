"""Cross-check the pinned opening after verification by the rent archive reader.

The counts are historical source coverage. No independent command, payment,
contract, current balance or production admission can be derived from them.
"""

import json
from collections import Counter, defaultdict
from decimal import Decimal, ROUND_CEILING, localcontext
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
    count = review_plan_rows(json.loads(raw))
    review_trade_inputs(raw, count, json.loads(archive.read('parent/gcu-opening-plan.json')),
                        json.loads(archive.read('parent/source-package/incoming-manifest.json')))
    return count


def review_trade_inputs(raw, count, gcu, incoming):
    # Same planning bytes were used for GCU calibration. No independent trade
    # records are supplied by this input manifest. This cannot prove zero trades.
    require(gcu['referenceNature'] == 'UNSIGNED_PLANS_NOT_EXECUTABLE_QUOTES' and
            gcu['planCount'] == str(count) and gcu['inputs']['tradePlansBytes'].encode() == raw,
            'TRADE_REFERENCE')
    require(incoming['ownerRecords'] == [] and set(incoming['operating']) == {'finalSeed'} and
            set(incoming) == {'schemaVersion', 'decision', 'assembly', 'ownerRecords',
                              'expectedBundleSha256', 'financial', 'operating'},
            'TRADE_INPUT_SCOPE')


def review_plan_rows(rows):
    plans = unique(rows, 'id')
    # The reviewed archive supplies a planning schema only. A new execution
    # or signature field needs separate review, even with the old status.
    fields = set(('id commodityId unit sellerCountryId buyerCountryId sellerEntityId '
                  'buyerEntityId fromNodeId toNodeId quantityPerDay freightTonnesDay '
                  'referenceUnitPriceGcu distanceKmEstimate travelSimDaysEstimate mode '
                  'transportCostGcuDayProposal status physicalRouteStatus routeGeometry '
                  'requiresTransit routeId').split())
    require(len(plans) == 641 and all(
        set(p) == fields and p['status'] == 'UNSIGNED_CAPACITY_AND_TRADE_PLAN'
        for p in plans.values()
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


def review_h0_funding(facts, inputs, regions, raw, social, safety):
    """Consume each reservation once, against its independent purpose and balance."""
    accounts = unique(inputs['fundingAccounts'], 'accountRef')
    ceilings = unique(facts['funding'], 'accountId')
    positions = unique(facts['positions'], 'positionId')
    services = unique(facts['services'], 'serviceId')
    obligations = unique(facts['obligations'], 'obligationId')
    require(raw['accounts'] == raw['balances'] == inputs['fundingAccounts'] and
            raw['positionFunding'] == inputs['positionFunding'] and
            accounts.keys() == ceilings.keys(), 'FUNDING_MIRRORS')
    require(all(raw[k] is False for k in ('moneyCreated', 'balancesChanged', 'paymentsGenerated'))
            and all(safety[k] is False for k in ('wagesOrBenefitsPaid', 'paymentEventsGenerated')),
            'H0_PAYMENT')
    empty = ('historyEvents', 'financialPostings', 'serviceEvents')
    require(all(social[k] == [] for k in empty), 'H0_HISTORY')
    require(social['worldId'] == safety['worldId'] == inputs['worldId'] and
            social['seedId'] == inputs['seedId'], 'H0_SCOPE')
    allocations = unique(raw['allocations'], 'fundingRef')
    unique(raw['allocations'], 'purposeId')
    counts = Counter()
    totals = defaultdict(Decimal)

    def take(ref, kind, purpose, location, amount):
        a = allocations.pop(ref, None)
        require(a and a['kind'] == kind and a['purposeId'] == purpose and
                a['locationId'] == location and a['countryId'] == regions[location]['countryId'],
                'ALLOCATION_PURPOSE')
        account = accounts.get(a['accountRef'])
        payroll = kind == 'PAYROLL'
        period = ('SIM_30_DAYS', '30') if kind == 'WELFARE' else ('SIM_DAY', '1')
        require(account and (payroll or account['payerRole'] == 'GOV') and
                all(a[k] == account[k] for k in
                    ('countryId', 'payerEntityId', 'currency', 'sourceBalanceRef')) and
                (a['period'], a['periodDays']) == period, 'ALLOCATION_SCOPE')
        require(Decimal(a['amount']) == amount > 0 and
                Decimal(a['requestedReservationAmount']) == amount and
                Decimal(a['uncoveredReservationAmount']) == 0, 'ALLOCATION_AMOUNT')
        totals[a['accountRef'], payroll] += amount
        counts[kind] += 1
        return a

    for p in inputs['positionFunding']:
        job = positions[p['positionId']]
        o = obligations[job['wageObligationId']]
        a = take(p['fundingRef'], 'PAYROLL', job['positionId'], job['regionId'], Decimal(o['amount']))
        require(a == p and a['accountRef'] == o['fundingId'] and
                a['filledCount'] == job['filledCount'] and
                a['exactFirstDayPayrollLC'] == o['exactFirstDayPayroll'], 'PAYROLL_BINDING')

    programmes = unique(safety['programmes'], 'programmeId')
    require(programmes.keys() == {k for k, s in services.items() if s['kind'] == 'WELFARE'},
            'PROGRAMME_COVERAGE')
    for key, p in programmes.items():
        s = services[key]
        o = obligations[s['obligationIds'][0]]
        # Reserve the application envelope in cents. Only the scheduled subset is owed.
        amount = (Decimal(p['benefitAmount']) * int(p['applied'])).quantize(
            Decimal('0.01'), rounding=ROUND_CEILING)
        a = take(p['fundingRef'], 'WELFARE', key, s['regionId'], amount)
        require(p['initialObligationId'] == o['obligationId'] and
                p['locationId'] == s['regionId'] and p['countryId'] == a['countryId'] and
                p['benefitCurrency'] == a['currency'] and a['accountRef'] == o['fundingId'] and
                Decimal(p['benefitAmount']) == Decimal(o['unitAmount']) and
                p['dueSimDay'] == o['dueSimDay'] and p['applied'] == s['demandCount'] and
                p['verified'] == s['allocatedCount'] and
                p['approved'] == p['scheduled'] == p['scheduledUnpaidRecipients'] == o['units'] and
                int(p['approved']) <= int(p['verified']) <= int(p['applied']) and
                Decimal(o['amount']) <= amount and p['status'] == 'SCHEDULED_UNPAID' and
                p['paymentEventsGenerated'] is False and p['actualPaidCost'] == p['paid'] == '0',
                'WELFARE_GRANT')

    area = unique(social['regions'], 'locationId')
    require(area.keys() == regions.keys(), 'SERVICE_REGIONS')
    for location, r in area.items():
        b, med = r['funding'], r['healthcare']
        require(b['locationId'] == location and
                b['countryId'] == r['countryId'] == regions[location]['countryId'] and
                med['initialDeliveredEpisodes'] == med['deliveredEpisodesAtGenesis'] == '0' and
                med['historicalServiceEvents'] == [], 'H0_SERVICE')
        for name, service in [('education', 'EDUCATION'), ('healthcare', 'HOSPITAL')]:
            # Same canonical purpose as postwarSocialServiceFundingPurpose.
            scope = {k: social[k] for k in ('worldId', 'seedId', 'policyFingerprint')}
            scope.update(locationId=location, service=service)
            digest = sha256(json.dumps(scope, sort_keys=True, separators=(',', ':')).encode())
            purpose = 'POSTWAR_SERVICE_' + digest.hexdigest()[:40].upper()
            a = take(b[name + 'BudgetRef'], 'OPERATING', purpose, location,
                     Decimal(b[name + 'BudgetAvailable']))
            require(b['currency'] == a['currency'], 'OPERATING_CURRENCY')

    require(not allocations and counts == {'PAYROLL': 6366, 'OPERATING': 244, 'WELFARE': 1098},
            'ALLOCATION_COVERAGE')
    for ref, account in accounts.items():
        wages, public = totals[ref, True], totals[ref, False]
        require(wages == Decimal(account['reservedPayrollAmount']) and
                public == Decimal(account['reservedPublicAmount']) and
                wages + public == Decimal(account['reservedAmount']) ==
                Decimal(ceilings[ref]['ceilingAmount']) ==
                Decimal(account['availableAmount']) - Decimal(account['remainingAmount']),
                'ALLOCATION_CONSERVATION')
    return {'fundingAllocations': sum(counts.values()), 'allocationsByKind': dict(counts),
            'socialRegions': len(area), 'regionsWithZeroOpeningMedicalDelivery': len(area),
            'socialOpeningCounts': {k: len(social[k]) for k in empty},
            'wagesOrBenefitsPaid': safety['wagesOrBenefitsPaid']}


def review_housing(facts, regions, receipts):
    housing = unique(facts['housing'], 'housingCohortId')
    linked = set()
    private = public = 0
    for r in receipts:
        require(r['rentPaidAtOpening'] == r['rentAccruedAtOpening'] == '0', 'H0_RENT')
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
    return {'privateLeasePairs': private, 'publicRuleOnlyGroups': public,
            'zeroOpeningRentReceipts': len(receipts)}


def verified_documents(rows):
    documents = unique(rows, 'documentId')
    require(len(documents) == 99 and all(
        sha256(d['bytes'].encode()).hexdigest() == d['sha256']
        for d in documents.values()), 'DOCUMENT_DIGEST')
    return documents


def review_business_originals(parent, source, receipts, unsigned_plans):
    require(source['sourceId'] == OPERATING, 'OPERATING_SOURCE')
    require(unsigned_plans == 641, 'TRADE_PLANS_ONLY')
    data = json.loads(source['canonicalPayload'])
    carrier = data['carrier']
    # The caller has already checked the exact immutable archive, parent,
    # child, receipt bytes and canonical seed fingerprints. Reuse that read.
    require(carrier['worldId'] == parent['worldId'] and
            carrier['openingSimDay'] == '0', 'OPENING_SCOPE')
    documents = verified_documents(carrier['documents'])
    social = carrier['socialEmployment']
    require(social['inputs']['seedId'] == parent['seedId'] and
            not social['state']['plans'] and not social['state']['appliedOperations'],
            'OPENING_EMPLOYMENT_SCOPE')
    facts = carrier['facts']
    regions = unique(facts['regions'], 'regionId')
    countries = {r['countryId'] for r in regions.values()}
    require(len(regions) == 122 and len(countries) == 70 and
            countries == set(unique(receipts, 'countryId')), 'REGIONS')
    with localcontext() as context:
        context.prec = 120
        funding = review_h0_funding(
            facts, social['inputs'], regions, json.loads(documents['RAW_FUNDING']['bytes']),
            json.loads(documents['RAW_SOCIALFINALIZED']['bytes']),
            json.loads(documents['RAW_PUBLICSAFETY']['bytes']))
    return {
        'classification': 'H0_SOURCE_REVIEW_ONLY',
        'verifiedDocumentDigests': len(documents), **funding,
        'documents': len(documents), 'countries': len(countries), 'regions': len(regions),
        **review_obligations(facts, social['inputs'], regions),
        **review_housing(facts, regions, receipts),
        'unsignedPlans': unsigned_plans, 'actualTrades': 'UNKNOWN',
        'tradeEvidence': {'v21Execution': 'NO_INDEPENDENT_ORIGINAL_IN_REVIEWED_INPUTS',
                          'v22BilateralSignatures': 'NO_INDEPENDENT_ORIGINAL_IN_REVIEWED_INPUTS',
                          'zeroTradeBook': 'NOT_ESTABLISHED'},
        'currentServiceDelivery': 'NOT_ASSESSED', 'currentRentCollection': 'NOT_ASSESSED',
        'dailyStageReceipts': 'NOT_ASSESSED', 'dailyClosure': 'NOT_ASSESSED',
        'runtimeBusinessAcceptance': 'NOT_ASSESSED',
    }
