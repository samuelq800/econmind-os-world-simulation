/** Disposable World capacity rehearsal. Native PostgreSQL, fixtures and driver are
 * local to this runner; only the forked registered Node belongs to the 4 GiB cgroup. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';
import { it } from 'vitest';
import { prepareFreshRegisteredNodeRehearsal } from '../support/fresh-registered-node-rehearsal.js';
import { createRegisteredFinalDriver } from '../support/postwar-registered-final-driver.js';
import { prepareFreshIndustryH0 } from '../support/prepare-fresh-industry-h0.js';

const required = (key: string) => {
  const result = process.env[key];
  assert(result, 'MISSING_CAPACITY_INPUT:' + key);
  return result;
};
const p95 = (samples: number[]) => samples.length
  ? samples.slice().sort((a,b)=> a-b)[Math.ceil(samples.length * .95) - 1]
  : null;

it.skipIf(process.env.ECONMIND_CAPACITY_TEST_ONLY !== '1')(
  'measures native registered Node under bounded concurrent reads and serialized durable writes, then cold-recovers',
  async () => {
    const repositoryRoot = path.resolve(import.meta.dirname, '../..');
    const evidenceDirectory = required('ECONMIND_REGISTERED_FINAL_EVIDENCE_DIR');
    const cgroupFile = required('ECONMIND_CAPACITY_CGROUP_RECORD');
    assert(evidenceDirectory.startsWith('/workspace/.cloud-setup/evidence/'));
    const durationMs = Number(required('ECONMIND_CAPACITY_DURATION_MS'));
    assert([60000, 1800000].includes(durationMs));
    await mkdir(evidenceDirectory, { recursive: true });
    const metrics: Record<string,unknown> = { scope: 'TEST_ONLY_NATIVE_NODE_CGROUP_NOT_PRODUCTION', durationMs,
      targetReadRps: 20, targetWritePerMinute: 20, status: 'SETUP', phases: [] };
    const save = () => writeFile(path.join(evidenceDirectory, 'mixed-capacity-summary.json'), JSON.stringify(metrics,null,2)+'\n');
    const phases = metrics.phases as unknown[];
    let prepared: Awaited<ReturnType<typeof prepareFreshRegisteredNodeRehearsal>> | undefined;
    let driver: ReturnType<typeof createRegisteredFinalDriver> | undefined;
    const cap = async () => {
      const group = (await readFile(cgroupFile,'utf8')).trim();
      assert.match(group, /^\/sys\/fs\/cgroup\/world-capacity-[0-9]+$/u);
      const read = async (file: string) => (await readFile(path.join(group,file),'utf8')).trim();
      assert.equal(await read('memory.max'), '4294967296');
      assert.equal(await read('memory.swap.max'), '0');
      assert.equal(await read('cpu.max'), '200000 100000');
      return { peakBytes: Number(await read('memory.peak')), memoryEvents: await read('memory.events'), cpuStat: await read('cpu.stat') };
    };
    try {
      await save();
      prepared = await prepareFreshRegisteredNodeRehearsal({ repositoryRoot, evidenceDirectory,
        manifestFile: required('ECONMIND_FRESH_SOURCE_MANIFEST'),
        expectedCommit: required('ECONMIND_REGISTERED_FINAL_CANDIDATE_SHA') });
      const {fixture, setup, descriptor} = prepared;
      const worldId = fixture.marker.worldId;
      await prepareFreshIndustryH0({ marker: fixture.marker, clone: fixture.clone,
        publisherRole: setup.roles.publication,
        evidencePath: path.join(evidenceDirectory, 'industry-h0-preparation.json') });
      const allowedOrigin = 'https://pages-test.example';
      driver = createRegisteredFinalDriver({ repositoryRoot, evidenceDirectory, worldId, installer: fixture.clone.installer,
        allowedOrigin, signToken: (countryId) => { assert(countryId === 'COUNTRY_01' || countryId === 'COUNTRY_02'); return setup.signToken(countryId); } });
      const d = driver;
      const launch = async (name: string) => {
        const started = performance.now();
        await d.launch(descriptor);
        const capResult = await cap();
        phases.push({ name, startupMs: Math.round(performance.now()-started), ...capResult });
        await save();
      };

      // Restrict profiling to the verified disposable, Unix-socket clone.
      assert.match(fixture.clone.database,/^postwar_clone_[a-z0-9_]{1,24}_[a-f0-9]{10}$/u);
      assert.equal(fixture.marker.classification,'TEST_ONLY_ISOLATED_REFERENCE_NOT_PRODUCTION');
      const local = await fixture.clone.installer.query<{ db:string; unix:boolean; local_only:boolean }>(
        "select current_database() as db, inet_server_addr() is null as unix, current_setting('listen_addresses')='' as local_only");
      assert.deepEqual(local.rows,[{db:fixture.clone.database,unix:true,local_only:true}]);
      await fixture.clone.installer.query(`alter database "${fixture.clone.database}" set track_functions to 'pl'`);
      await launch('cold-1');
      assert.deepEqual(await d.readHead(), {worldVersion:'0',eventSequence:'0'});
      const pgCpu = async () => {
        const name=fixture.marker.ownedContainer;
        if (!/^[a-z0-9][a-z0-9_.-]{1,100}$/u.test(name)) return null;
        const run=promisify(execFile);
        const {stdout: owner}=await run('docker',['inspect','--format',
          '{{index .Config.Labels "econmind.reference.nonce"}}',name],{timeout:3000,maxBuffer:16384});
        assert.equal(owner.trim(),fixture.marker.ownershipNonce);
        const {stdout}=await run('docker',['exec',name,'cat','/sys/fs/cgroup/cpu.max',
          '/sys/fs/cgroup/cpu.stat'],{timeout:3000,maxBuffer:16384});
        const [quota,...lines]=stdout.trim().split('\n');
        const cpu=Object.fromEntries(lines.map(line=>line.trim().split(/\s+/u)).filter(([key,value])=>
          ['usage_usec','nr_periods','nr_throttled','throttled_usec'].includes(key!) && /^\d+$/u.test(value??''))
          .map(([key,value])=>[key,Number(value)]));
        return {quota: /^\d+ \d+$/u.test(quota??'') ? quota : 'UNAVAILABLE',...cpu};
      };
      type FunctionStats={ name:string; calls:number; total_ms:number; self_ms:number };
      const pgFunctions=async () => {
        const result=await fixture.clone.installer.query<FunctionStats>(`
          select funcname::text as name,sum(calls)::float8 as calls,
            sum(total_time)::float8 as total_ms,sum(self_time)::float8 as self_ms
          from pg_catalog.pg_stat_user_functions
          where schemaname='world_v2' and funcname ~ '^[a-z_][a-z_0-9]{1,62}$'
          group by funcname order by funcname
        `);
        return result.rows;
      };
      const functionDelta=(before:FunctionStats[],after:FunctionStats[]) => {
        const prior=new Map(before.map(row=>[row.name,row]));
        return after.map(row=>{
          const old=prior.get(row.name);
          return {name:row.name,calls:row.calls-(old?.calls??0),
            totalMs:Math.round(row.total_ms-(old?.total_ms??0)),
            selfMs:Math.round(row.self_ms-(old?.self_ms??0))};
        }).filter(row=>row.calls>0).sort((a,b)=>b.selfMs-a.selfMs).slice(0,24);
      };
      const p = setup.policies.COUNTRY_01;
      const capacityId = () => randomUUID().replaceAll('-','').toUpperCase();
      const revision = 'CAPACITY_ENV_' + capacityId();
      const budget = async (operation: 'SET_ENVELOPE'|'APPROVE_NEW_LINE') => {
        const id = capacityId(), set = operation==='SET_ENVELOPE';
        return d.makeRequest({ countryId:'COUNTRY_01', officeId:'FINANCE', commandType:'CORE_FINANCE_BUDGET_APPROPRIATION_V1',
          commandId:'CAPACITY_CMD_'+id,idempotencyKey:'CAPACITY_KEY_'+id,
          payload:{operation,scope:{worldId,countryId:'COUNTRY_01',entityRef:p.governmentEntityId,envelopeRef:p.envelopeRef,effectivePeriodRef:p.effectivePeriodRef},
            currency:p.currency,amount:set?'1000':'1',envelopeRevisionRef:revision,lineRef:set?null:'CAPACITY_LINE_'+id,
            revisionRef:set?revision:'CAPACITY_REV_'+id,predecessorRevisionRef:null} });
      };
      const writeStages = { buildMs: [] as number[], submitDriverMs: [] as number[], submitHttpMs: [] as number[],
        consumeToRpcResultMs: [] as number[], verifyAndRecordMs: [] as number[] };
      const evidence = d.report as { http: {elapsedMs: number}[]; stages: {name: string;at: string}[] };
      const apply = async (operation: 'SET_ENVELOPE'|'APPROVE_NEW_LINE') => {
        const start = performance.now();
        const request = await budget(operation);
        const built = performance.now();
        const fingerprint = await d.submit(request);
        const submitted = performance.now(), consumeStarted = Date.now(), startStage = evidence.stages.length;
        await d.consume(request.request.commandId,{countryId:request.request.countryId,commandType:request.request.commandType,fingerprint});
        if (operation === 'APPROVE_NEW_LINE') {
          const step = evidence.stages.slice(startStage).find((entry) => entry.name === 'ACTUAL_CONSUMPTION_STEP');
          writeStages.buildMs.push(built-start);
          writeStages.submitDriverMs.push(submitted-built);
          const actualHttpMs = evidence.http.at(-1)?.elapsedMs;
          if (typeof actualHttpMs === 'number' && Number.isFinite(actualHttpMs)) writeStages.submitHttpMs.push(actualHttpMs);
          if (step) {
            const t = Date.parse(step.at);
            writeStages.consumeToRpcResultMs.push(Math.max(0,t-consumeStarted));
            writeStages.verifyAndRecordMs.push(Math.max(0,Date.now()-t));
          }
        }
        return request;
      };
      let last = await apply('SET_ENVELOPE');
      await d.recover(last);
      const profileBefore=await pgFunctions();
      const cpuBefore=await pgCpu().catch(()=>null);
      metrics.status='MIXED';
      metrics.mixedStartedAt = new Date().toISOString();
      await save();
      console.info('CAPACITY_MIXED_STARTED', metrics.mixedStartedAt, 'durationMs', durationMs);
      const begin = performance.now(), end = begin + durationMs;
      const latencies:number[] = [], headersLatencies:number[] = [], writeLatencies:number[] = [];
      const readWindows = Array.from({length:Math.ceil(durationMs/300000)},()=>({latency:[] as number[], errors:0}));
      let peakReadInFlight = 0;
      const dispatchedReadInFlight: number[] = [];
      const readErrors:Record<string,number> = {}, reads = new Set<Promise<void>>();
      const count = (key:string) => { readErrors[key]=(readErrors[key]??0)+1; };
      let sent=0, dropped=0, writeAttempts=0, writeError:string|null=null;
      let token:string|undefined, validThrough=0;
      const readOne = async () => {
        const t0 = performance.now();
        const window = readWindows[Math.min(readWindows.length-1, Math.floor((t0-begin)/300000))]!;
        try {
          if (!token || t0 > validThrough) { token = setup.signToken('COUNTRY_01'); validThrough=t0+30000; }
          const response = await fetch(d.origin()+'/v1/postwar-office-runtime',
            { method:'POST',headers:{origin:allowedOrigin,authorization:'Bearer '+token,'content-type':'application/json'},
              body:JSON.stringify({schemaVersion:'postwar-office-runtime-read-v1',requestId:randomUUID(),
                operation:'READ_CURRENT_OFFICE_OPENING',officeId:'FINANCE',dataset:'ledger-balances',page:{offset:0,limit:25}}),
              signal:AbortSignal.timeout(10000) });
          const headsMs = performance.now()-t0;
          const parsed = await response.json() as {ok?:boolean;error?:{code?:string}};
          if (response.status === 200 && parsed.ok === true) {
            const ms=performance.now()-t0; latencies.push(ms); headersLatencies.push(headsMs); window.latency.push(ms);
          } else { window.errors++; count('HTTP_'+response.status+'_'+(parsed.error?.code??'unknown')); }
        } catch(error) { window.errors++; count(error instanceof Error?error.name:'UNKNOWN'); }
      };
      const readLoop = async () => {
        for (let due=begin; due<end; due+=50) {
          const delay=due-performance.now(); if(delay>0) await sleep(delay);
          if (performance.now()-due>250 || reads.size>=128) { dropped++; continue; }
          sent++;
          const task=readOne(); reads.add(task);
          peakReadInFlight=Math.max(peakReadInFlight,reads.size);
          dispatchedReadInFlight.push(reads.size);
          void task.finally(()=>reads.delete(task));
        }
        await Promise.all(reads);
      };
      const writeLoop = async () => {
        for (let due=begin+3000; due<=end; due+=3000) {
          const delay=due-performance.now(); if(delay>0) await sleep(delay);
          if (performance.now()>=end+1) break;
          const started = performance.now(); writeAttempts++;
          try { last = await apply('APPROVE_NEW_LINE'); writeLatencies.push(performance.now()-started); }
          catch (err) { writeError=err instanceof Error?err.message.slice(0,900):'UNKNOWN'; break; }
        }
      };
      // Sample only a bounded classification of active test-database sessions. No raw SQL/input appears in evidence.
      const dbWaitSamples:Record<string,number> = {};
      let dbSamplingFailures=0, availabilitySamplingFailures=0, dbSamples=0, done=false;
      const poll = new AbortController();
      // Classify exact-head availability in one test-fixture snapshot. Count
      // only fixed labels: no country, head identifiers, SQL, rows or tokens in CI.
      const financialAvailability: Record<string,number> = {};
      const availabilityQueryMs: number[] = [];
      const sampleFinancialAvailability = async () => {
        const started = performance.now();
        const { rows } = await fixture.clone.installer.query<{ bucket:string }>(`
          select case when paged.document_ref is not null then
            case when exists (
              select 1 from world_v2.postwar_paged_current_revocation r
              where r.world_id=h.world_id and r.document_ref=paged.document_ref
            ) then 'PAGED_REVOKED'
            when not exists (
              select 1 from world_v2.authoritative_event e
              where e.world_id=h.world_id and e.world_version=h.world_version
                and e.event_sequence=h.event_sequence
                and e.event_id=paged.coverage->>'coveredThroughEventId'
                and e.event_fingerprint=paged.coverage->>'coveredThroughEventFingerprint'
            ) then 'PAGED_EVENT_NOT_BOUND'
            when paged.total_rows>0 and not exists (
              select 1 from world_v2.postwar_paged_current_page p
              where p.world_id=h.world_id and p.document_ref=paged.document_ref
                and p.row_offset=0 and p.row_count>0
            ) then 'PAGED_FIRST_PAGE_MISSING'
            else 'PAGED_PRESENT' end
            when legacy.document_ref is not null then 'LEGACY_PRESENT'
            else 'NO_EXACT_HEAD_DOCUMENT' end as bucket
          from world_v2.world_head h
          left join world_v2.postwar_paged_current_document paged
            on paged.world_id=h.world_id and paged.world_version=h.world_version
            and paged.event_sequence=h.event_sequence and paged.country_id=$2
            and paged.office_id='FINANCE' and paged.dataset='ledger-balances'
          left join world_v2.postwar_mixed_current_document legacy
            on legacy.world_id=h.world_id and legacy.world_version=h.world_version
            and legacy.event_sequence=h.event_sequence and legacy.country_id=$2
            and legacy.office_id='FINANCE' and legacy.dataset='ledger-balances'
          where h.world_id=$1
        `, [worldId, 'COUNTRY_01']);
        const bucket = rows.length === 1 ? rows[0]!.bucket : 'NON_UNIQUE_OR_MISSING_HEAD';
        financialAvailability[bucket]=(financialAvailability[bucket]??0)+1;
        availabilityQueryMs.push(performance.now()-started);
      };
      const sampleDb = async () => {
        while (!done) {
          try {
            const { rows } = await fixture.clone.installer.query<{ group_name:string; count:number }>(`
              select (
                case when query ilike '%read_postwar_paged_current_page%' then 'FINANCE_PAGE'
                     when query ilike '%read_postwar_mixed_current%' then 'FINANCE_MIXED'
                     when query ilike '%publish_postwar%' or query ilike '%postwar_publish%' then 'PROJECTION_PUBLISH'
                     when query ilike '%materialization%' then 'MATERIALIZATION'
                     when query ilike '%consumer%' then 'CONSUMER'
                     when query ilike '%read_postwar_office_projection_seats%' then 'FINANCE_SEAT'
                     when query ilike '%current_setting%transaction_read_only%' then 'READER_ROLE_CHECK'
                     else 'OTHER' end
              ) || ':' || coalesce(wait_event_type, 'RUNNABLE') as group_name, count(*)::int as count
              from pg_catalog.pg_stat_activity
              where datname=current_database() and pid<>pg_backend_pid()
                and state in ('active','idle in transaction','idle in transaction (aborted)')
              group by 1`);
            dbSamples++;
            if (dbSamples % 2 === 1) {
              try { await sampleFinancialAvailability(); }
              catch { availabilitySamplingFailures++; }
            }
            for (const row of rows) dbWaitSamples[row.group_name]=(dbWaitSamples[row.group_name]??0)+row.count;
          } catch { dbSamplingFailures++; }
          await sleep(2000,undefined,{signal:poll.signal}).catch(()=>undefined);
        }
      };
      const sampling = sampleDb();
      try { await Promise.all([readLoop(),writeLoop()]); }
      finally { done=true; poll.abort(); await sampling; }
      metrics.postgresProfile={scope:'TEST_ONLY_FUNCTION_WALL_TIME_NOT_NESTED_SUM',
        functions:functionDelta(profileBefore,await pgFunctions()),
        cpuBefore,cpuAfter:await pgCpu().catch(()=>null)};
      metrics.diagnostics={
        readTimeToHeadersP95Ms:p95(headersLatencies), peakReadInFlight,
        dispatchedReadInFlightP95:p95(dispatchedReadInFlight),
        readFiveMinuteWindows:readWindows.map(w=>({successful:w.latency.length,errors:w.errors,p95Ms:p95(w.latency)})),
        writeStageP95Ms:Object.fromEntries(Object.entries(writeStages).map(([k,v])=>[k,{count:v.length,p95Ms:p95(v)}])),
        dbSamples,dbSamplingFailures,dbWaitSamples,
        financialAvailability, availabilitySamplingFailures, availabilityQueryP95Ms:p95(availabilityQueryMs),
      };
      const loaded = await cap(); phases.push({name:'after-mixed',...loaded});
      metrics.read = {offered:durationMs/50,sent,dropped,successful:latencies.length,errors:readErrors,p95Ms:p95(latencies)};
      metrics.write = {offered:Math.floor(durationMs/3000),attempted:writeAttempts,finalized:writeLatencies.length,error:writeError,p95Ms:p95(writeLatencies)};
      metrics.mixedDrainedAt = new Date().toISOString();
      metrics.status='RECOVERY'; await save();
      console.info('CAPACITY_MIXED_DRAINED', metrics.mixedDrainedAt);
      const head=await d.readHead();
      await d.stop(); await launch('cold-2'); assert.deepEqual(await d.readHead(),head); await d.recover(last);
      await d.stop(); await launch('cold-3'); assert.deepEqual(await d.readHead(),head); await d.recover(last);
      assert.deepEqual(await d.readHead(),head);
      metrics.recovery='EXACT_FINAL_NO_ADDITIONAL_WORLD_TRANSITION';
      const accepted = phases.every((phase) => {
        const m = phase as {peakBytes:number;memoryEvents:string};
        return m.peakBytes<=Math.floor(3.2*1024**3) && /^oom 0$/m.test(m.memoryEvents) && /^oom_kill 0$/m.test(m.memoryEvents);
      }) && sent===durationMs/50 && !dropped && Object.keys(readErrors).length===0 && (p95(latencies)??Infinity)<=2000
         && !writeError && writeLatencies.length>=Math.floor(durationMs/3000)-1;
      metrics.status=accepted?'PASSED_SCENARIO':'MEASURED_NOT_WITHIN_BUDGET';
      assert(accepted,'CAPACITY_GATES_NOT_MET_SEE_SUMMARY');
    } catch (err) {
      if (metrics.status!=='MEASURED_NOT_WITHIN_BUDGET') metrics.status='FAILED_OR_BLOCKED';
      metrics.error=err instanceof Error?err.message.slice(0,1200):'UNKNOWN';
      // Report only the last HTTP status and a bounded, machine-readable error
      // code. The fixture's full driver evidence contains input payloads.
      try {
        const evidence = JSON.parse(await readFile(path.join(evidenceDirectory,'driver-progress.json'),'utf8')) as {
          http?: {status?:number}[];
          stages?: {name?:string;responseBody?:{code?:unknown;status?:unknown;error?:unknown}}[];
        };
        const lastHttp = evidence.http?.at(-1);
        const failure = evidence.stages?.at(-1);
        const body = failure?.name==='HTTP_FAILURE' ? failure.responseBody : undefined;
        const error = body?.error;
        const code = typeof error==='object' && error!==null && 'code' in error ? error.code : body?.code ?? error;
        if (typeof lastHttp?.status==='number') metrics.lastDriverHttp = {
          status: lastHttp.status,
          ...(typeof code==='string' && /^[A-Z][A-Z0-9_]{1,79}$/.test(code) ? {code} : {}),
          ...(typeof body?.status==='string' && /^[A-Z][A-Z0-9_]{1,79}$/.test(body.status) ? {result:body.status} : {}),
        };
      } catch { /* diagnostic only; retain the original test failure */ }
      throw err;
    } finally {
      try { await driver?.stop(); } finally {
        try { await prepared?.setup.close(); } finally {
          try { await prepared?.fixture.cleanup(); } finally { await save(); }
        }
      }
    }
  }, 4800000);
