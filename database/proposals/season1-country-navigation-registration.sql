-- CANDIDATE ONLY. No production execution/publication is authorized here.
-- Country ownership/navigation only. No world_v2, Office, seat or economic grant.
begin;
create table public.season1_country_allocations (
  season_id uuid not null references public.world_preseason_seasons(id),
  team_id uuid not null references public.world_preseason_teams(id),
  country_code text not null check(country_code ~ '^(0[1-9]|[1-6][0-9]|70)$'),
  assignment_method text not null check(assignment_method in ('OWNER_CONFIRMED_SELECTION','OWNER_AUTHORIZED_DRAW')),
  confirmation_ref text not null check(length(confirmation_ref) between 1 and 256),
  confirmed_at timestamptz not null,
  batch_id text not null check(batch_id ~ '^SEASON1_[a-f0-9]{24}$'),
  source_snapshot_hash text not null check(source_snapshot_hash ~ '^[a-f0-9]{64}$'),
  source_team_hash text not null check(source_team_hash ~ '^[a-f0-9]{64}$'),
  source_membership_hash text not null check(source_membership_hash ~ '^[a-f0-9]{64}$'),
  source_selected_at timestamptz,
  created_at timestamptz not null default now(),
  primary key(season_id,team_id),
  unique(season_id,country_code)
);
alter table public.season1_country_allocations enable row level security;
revoke all on public.season1_country_allocations from public,anon,authenticated;

create function public.season1_country_team_hash(p_team uuid)
returns text language sql stable security definer set search_path='' as $$
  select encode(sha256(convert_to(jsonb_build_array(t.id,t.season_id,t.capacity,t.recruitment_locked,t.status,t.captain_user_id)::text,'UTF8')),'hex')
  from public.world_preseason_teams t where t.id=p_team;
$$;
create function public.season1_country_membership_hash(p_team uuid,p_season uuid)
returns text language sql stable security definer set search_path='' as $$
  select coalesce(encode(sha256(convert_to(string_agg(m.id::text||'/'||m.user_id::text||'/'||m.member_role||'/'||coalesce(p.account_status,'MISSING')||'/'||(u.id is not null)::text||'/'||coalesce(u.is_anonymous,false)::text,'|' order by m.id),'UTF8')),'hex'),encode(sha256(''::bytea),'hex'))
  from public.world_preseason_team_members m
  left join public.profiles p on p.user_id=m.user_id left join auth.users u on u.id=m.user_id
  where m.team_id=p_team and m.season_id=p_season;
$$;
revoke all on function public.season1_country_team_hash(uuid),public.season1_country_membership_hash(uuid,uuid) from public,anon,authenticated;

create function public.get_world_preseason_my_country()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_season uuid; v_team uuid; v_count integer; v_code text;
begin
  perform public.world_preseason_require_participant();
  if not exists(select 1 from auth.users u where u.id=auth.uid() and not coalesce(u.is_anonymous,false)) then raise exception 'REGISTERED_ACCOUNT_REQUIRED'; end if;
  select id into v_season from public.world_preseason_seasons where code='season-1';
  select count(*),min(m.team_id::text)::uuid into v_count,v_team
  from public.world_preseason_team_members m join public.world_preseason_teams t on t.id=m.team_id and t.season_id=m.season_id
  where m.season_id=v_season and m.user_id=auth.uid() and t.status not in ('dissolved','frozen');
  if v_count>1 then raise exception 'MEMBERSHIP_CONFLICT'; end if;
  if v_count=0 then return jsonb_build_object('ok',true,'kind','UNBOUND','reason','NO_ACTIVE_MEMBERSHIP','worldAuthorityGranted',false); end if;
  select a.country_code into v_code from public.season1_country_allocations a
  join public.world_preseason_teams t on t.id=a.team_id and t.season_id=a.season_id
  where a.season_id=v_season and a.team_id=v_team;
  if v_code is null then return jsonb_build_object('ok',true,'kind','UNBOUND','reason','NO_CONFIRMED_ALLOCATION','worldAuthorityGranted',false); end if;
  return jsonb_build_object('ok',true,'kind','BOUND','countryCode',v_code,
    'href','/?atlas=explorer&country='||v_code,'worldAuthorityGranted',false);
end;
$$;
revoke all on function public.get_world_preseason_my_country() from public,anon,authenticated;
grant execute on function public.get_world_preseason_my_country() to authenticated;

-- Private owner/release-chain importer. Dry-run is the default. No client grant.
-- Source locks fence new choices, roster changes and account revocations through
-- the whole small batch; a 2s lock timeout aborts instead of waiting indefinitely.
create function public.import_season1_country_allocations(p_plan jsonb,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_season uuid; v_max integer; v_rows jsonb; r jsonb; t public.world_preseason_teams%rowtype;
  v_count integer; v_valid integer; v_captains integer; v_prior text; v_reason text;
  v_output jsonb:='[]'::jsonb; v_inserted integer:=0; v_ready integer:=0;
begin
  perform set_config('lock_timeout','2s',true);
  perform pg_advisory_xact_lock(hashtext('season1_country_allocation'));
  if p_plan->>'schema' is distinct from 'SEASON1_COUNTRY_ALLOCATION_PLAN_V1' or not coalesce(p_plan->>'batchId' ~ '^SEASON1_[a-f0-9]{24}$',false)
     or not coalesce(p_plan->>'snapshotHash' ~ '^[a-f0-9]{64}$',false) then raise exception 'INVALID_ALLOCATION_PLAN'; end if;
  v_rows:=coalesce(p_plan->'first','[]'::jsonb)||coalesce(p_plan->'second','[]'::jsonb);
  if jsonb_typeof(v_rows)<>'array' or exists(select 1 from jsonb_array_elements(v_rows) x group by x->>'teamId' having count(*)>1)
     or exists(select 1 from jsonb_array_elements(v_rows) x group by x->>'countryCode' having count(*)>1) then raise exception 'DUPLICATE_PLAN_MAPPING'; end if;
  lock table public.world_preseason_seasons,public.world_preseason_teams,public.world_preseason_team_members,
    public.world_preseason_country_preferences,public.profiles,auth.users in share mode;
  lock table public.season1_country_allocations in share row exclusive mode;
  select id,(config->>'maximumTeamSize')::integer into v_season,v_max from public.world_preseason_seasons where code='season-1';
  if v_season is null or v_max is null or p_plan->>'seasonId' is distinct from v_season::text then raise exception 'SEASON_SCOPE_MISMATCH'; end if;
  for r in select x from jsonb_array_elements(v_rows) x order by x->>'teamId' loop
    v_reason:=null;v_prior:=null;
    select * into t from public.world_preseason_teams where id=(r->>'teamId')::uuid;
    if not found or t.season_id<>v_season or r->>'seasonId'<>v_season::text then v_reason:='SEASON_OR_TEAM_MISMATCH';
    else
      select country_code into v_prior from public.season1_country_allocations where season_id=v_season and team_id=t.id;
      if found then v_reason:=case when v_prior=r->>'countryCode' then 'ALREADY_CORRECT' else 'EXISTING_ALLOCATION_CONFLICT' end;
      elsif exists(select 1 from public.season1_country_allocations where season_id=v_season and country_code=r->>'countryCode') then v_reason:='COUNTRY_CONFLICT';
      elsif r->>'countryCode' !~ '^(0[1-9]|[1-6][0-9]|70)$' or not (p_plan->'canonicalCountryOrder' ? (r->>'countryCode')) and (r->>'batch')::int=2 then v_reason:='COUNTRY_OUTSIDE_REVIEWED_POOL';
      elsif exists(select 1 from public.world_preseason_country_preferences p where p.season_id=v_season and p.country_code=r->>'countryCode' and p.released_at is null and p.team_id<>t.id) then v_reason:='NEW_COUNTRY_RESERVATION';
      elsif public.season1_country_team_hash(t.id) is distinct from r->>'expectedTeamHash'
         or public.season1_country_membership_hash(t.id,v_season) is distinct from r->>'expectedMembershipHash' then v_reason:='PREFLIGHT_DRIFT';
      else
        select count(*),count(*) filter(where p.account_status='active' and u.id is not null and not coalesce(u.is_anonymous,false)),count(*) filter(where m.member_role='captain')
        into v_count,v_valid,v_captains from public.world_preseason_team_members m
        left join public.profiles p on p.user_id=m.user_id left join auth.users u on u.id=m.user_id where m.team_id=t.id and m.season_id=v_season;
        if t.status in ('dissolved','frozen') or v_count=0 or v_count<>v_valid or v_count>v_max or t.capacity<>v_max or v_captains<>1
          or not exists(select 1 from public.world_preseason_team_members m where m.team_id=t.id and m.season_id=v_season and m.user_id=t.captain_user_id and m.member_role='captain') then v_reason:='TEAM_INELIGIBLE';
        elsif (r->>'batch')::int=1 then
          if r->>'assignmentMethod'<>'OWNER_CONFIRMED_SELECTION' or r->>'approvalRef' is distinct from p_plan#>>'{approval,first,messageId}'
            or not t.recruitment_locked or v_count<3 or not exists(select 1 from public.world_preseason_country_preferences p where p.team_id=t.id and p.season_id=v_season
              and p.country_code=r->>'countryCode' and p.released_at is null and p.selected_at=(r->>'sourceSelectedAt')::timestamptz)
          then v_reason:='CONFIRMED_SELECTION_CHANGED'; end if;
        elsif (r->>'batch')::int=2 then
          if r->>'assignmentMethod'<>'OWNER_AUTHORIZED_DRAW' or r->>'approvalRef' is distinct from p_plan#>>'{approval,second,messageId}'
            or exists(select 1 from public.world_preseason_country_preferences p where p.team_id=t.id and p.released_at is null)
            or not(t.recruitment_locked or v_valid>=v_max) or p_plan->'protectedCountryCodes' ? (r->>'countryCode')
          then v_reason:='DRAW_ELIGIBILITY_CHANGED'; end if;
        else v_reason:='UNKNOWN_BATCH'; end if;
      end if;
    end if;
    if v_reason is null then
      v_ready:=v_ready+1;
      if not p_dry_run then
        insert into public.season1_country_allocations(season_id,team_id,country_code,assignment_method,confirmation_ref,confirmed_at,batch_id,
          source_snapshot_hash,source_team_hash,source_membership_hash,source_selected_at)
        values(v_season,t.id,r->>'countryCode',r->>'assignmentMethod',r->>'approvalRef',(r->>'confirmedAt')::timestamptz,p_plan->>'batchId',
          p_plan->>'snapshotHash',r->>'expectedTeamHash',r->>'expectedMembershipHash',(r->>'sourceSelectedAt')::timestamptz);
        v_inserted:=v_inserted+1;
      end if;
      v_reason:=case when p_dry_run then 'DRY_RUN_READY' else 'INSERTED' end;
    end if;
    v_output:=v_output||jsonb_build_array(jsonb_build_object('teamRef',r->>'teamRef','countryCode',r->>'countryCode','batch',(r->>'batch')::int,'result',v_reason));
  end loop;
  return jsonb_build_object('dryRun',p_dry_run,'ready',v_ready,'inserted',v_inserted,'rows',v_output);
end;
$$;
revoke all on function public.import_season1_country_allocations(jsonb,boolean) from public,anon,authenticated;

-- Only newly inserted rows owned by this exact batch are eligible for rollback.
create function public.rollback_season1_country_allocations(p_batch_id text,p_plan jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare v_rows jsonb; v_count integer;
begin
  if p_batch_id is distinct from p_plan->>'batchId' then raise exception 'ROLLBACK_BATCH_MISMATCH'; end if;
  perform pg_advisory_xact_lock(hashtext('season1_country_allocation'));
  v_rows:=coalesce(p_plan->'first','[]'::jsonb)||coalesce(p_plan->'second','[]'::jsonb);
  lock table public.season1_country_allocations in share row exclusive mode;
  if exists(select 1 from public.season1_country_allocations a where a.batch_id=p_batch_id and not exists(
    select 1 from jsonb_array_elements(v_rows) r where (r->>'teamId')::uuid=a.team_id and (r->>'seasonId')::uuid=a.season_id
      and r->>'countryCode'=a.country_code and r->>'approvalRef'=a.confirmation_ref
      and r->>'assignmentMethod'=a.assignment_method and (r->>'confirmedAt')::timestamptz=a.confirmed_at
      and (r->>'sourceSelectedAt')::timestamptz is not distinct from a.source_selected_at
      and p_plan->>'snapshotHash'=a.source_snapshot_hash
      and r->>'expectedTeamHash'=a.source_team_hash and r->>'expectedMembershipHash'=a.source_membership_hash))
  then raise exception 'ROLLBACK_TARGET_CHANGED'; end if;
  delete from public.season1_country_allocations where batch_id=p_batch_id;
  get diagnostics v_count=row_count;return v_count;
end;
$$;
revoke all on function public.rollback_season1_country_allocations(text,jsonb) from public,anon,authenticated;
commit;
