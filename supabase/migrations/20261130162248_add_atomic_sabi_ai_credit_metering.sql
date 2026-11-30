create table if not exists public.sabi_ai_credit_periods (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  period_start date not null,
  included_credits integer not null check (included_credits >= 0),
  consumed_credits integer not null default 0 check (consumed_credits >= 0),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, period_start)
);
create table if not exists public.sabi_ai_credit_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  period_start date not null,
  request_id text not null,
  source text not null default 'UNKNOWN',
  status text not null default 'RESERVED' check (status in ('RESERVED','CONSUMED','REFUNDED')),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (tenant_id, request_id)
);
alter table public.sabi_ai_credit_periods enable row level security;
alter table public.sabi_ai_credit_events enable row level security;
revoke all on public.sabi_ai_credit_periods from anon, authenticated;
revoke all on public.sabi_ai_credit_events from anon, authenticated;
grant all on public.sabi_ai_credit_periods to service_role;
grant all on public.sabi_ai_credit_events to service_role;
create or replace function public.sabi_reserve_ai_credit(p_tenant_id uuid,p_request_id text,p_source text default 'UNKNOWN')
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_sub public.tenant_subscriptions%rowtype;
  v_limit integer := 50;
  v_period_start date := date_trunc('month', now())::date;
  v_used integer;
  v_existing public.sabi_ai_credit_events%rowtype;
begin
  if p_tenant_id is null or coalesce(length(trim(p_request_id)),0) < 8 then raise exception 'INVALID_AI_CREDIT_REQUEST'; end if;
  select * into v_sub from public.tenant_subscriptions
  where tenant_id=p_tenant_id and is_active=true and status in ('ACTIVE','TRIAL')
  order by updated_at desc,created_at desc limit 1;
  if found then
    if v_sub.package_code='SYSTEM' then v_limit:=100000000;
    elsif v_sub.status='TRIAL' and v_sub.trial_expires_at>now() and upper(v_sub.package_code)='GROWTH' then
      v_limit:=250; v_period_start:=coalesce(v_sub.trial_started_at,v_sub.created_at)::date;
    elsif v_sub.status='ACTIVE' and (v_sub.paid_expires_at is null or v_sub.paid_expires_at>now()) then
      v_limit:=case upper(v_sub.package_code) when 'GROWTH' then 500 when 'BUSINESS_PRO' then 2000 when 'BUSINESS PRO' then 2000 when 'ENTERPRISE' then 10000 else 50 end;
    end if;
  end if;
  insert into public.sabi_ai_credit_periods(tenant_id,period_start,included_credits,consumed_credits)
  values(p_tenant_id,v_period_start,v_limit,0)
  on conflict(tenant_id,period_start) do update set included_credits=excluded.included_credits,updated_at=now();
  select * into v_existing from public.sabi_ai_credit_events where tenant_id=p_tenant_id and request_id=p_request_id;
  if found then
    select consumed_credits into v_used from public.sabi_ai_credit_periods where tenant_id=p_tenant_id and period_start=v_existing.period_start;
    return jsonb_build_object('allowed',v_existing.status<>'REFUNDED','included',v_limit,'used',coalesce(v_used,0),'remaining',greatest(0,v_limit-coalesce(v_used,0)),'period_start',v_existing.period_start,'status',v_existing.status,'duplicate',true);
  end if;
  select consumed_credits into v_used from public.sabi_ai_credit_periods where tenant_id=p_tenant_id and period_start=v_period_start for update;
  if v_used>=v_limit then return jsonb_build_object('allowed',false,'included',v_limit,'used',v_used,'remaining',0,'period_start',v_period_start,'status','EXHAUSTED'); end if;
  update public.sabi_ai_credit_periods set consumed_credits=consumed_credits+1,updated_at=now()
  where tenant_id=p_tenant_id and period_start=v_period_start returning consumed_credits into v_used;
  insert into public.sabi_ai_credit_events(tenant_id,period_start,request_id,source,status)
  values(p_tenant_id,v_period_start,p_request_id,left(coalesce(p_source,'UNKNOWN'),40),'RESERVED');
  return jsonb_build_object('allowed',true,'included',v_limit,'used',v_used,'remaining',greatest(0,v_limit-v_used),'period_start',v_period_start,'status','RESERVED','duplicate',false);
end; $$;
create or replace function public.sabi_settle_ai_credit(p_tenant_id uuid,p_request_id text,p_success boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_event public.sabi_ai_credit_events%rowtype; v_used integer;
begin
  select * into v_event from public.sabi_ai_credit_events where tenant_id=p_tenant_id and request_id=p_request_id for update;
  if not found then return jsonb_build_object('success',false,'reason','RESERVATION_NOT_FOUND'); end if;
  if v_event.status<>'RESERVED' then
    select consumed_credits into v_used from public.sabi_ai_credit_periods where tenant_id=p_tenant_id and period_start=v_event.period_start;
    return jsonb_build_object('success',true,'status',v_event.status,'used',coalesce(v_used,0));
  end if;
  if p_success then update public.sabi_ai_credit_events set status='CONSUMED',settled_at=now() where id=v_event.id;
  else
    update public.sabi_ai_credit_events set status='REFUNDED',settled_at=now() where id=v_event.id;
    update public.sabi_ai_credit_periods set consumed_credits=greatest(0,consumed_credits-1),updated_at=now()
    where tenant_id=p_tenant_id and period_start=v_event.period_start;
  end if;
  select consumed_credits into v_used from public.sabi_ai_credit_periods where tenant_id=p_tenant_id and period_start=v_event.period_start;
  return jsonb_build_object('success',true,'status',case when p_success then 'CONSUMED' else 'REFUNDED' end,'used',coalesce(v_used,0));
end; $$;
revoke all on function public.sabi_reserve_ai_credit(uuid,text,text) from public,anon,authenticated;
revoke all on function public.sabi_settle_ai_credit(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.sabi_reserve_ai_credit(uuid,text,text) to service_role;
grant execute on function public.sabi_settle_ai_credit(uuid,text,boolean) to service_role;