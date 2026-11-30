create or replace function public.sabi_get_ai_credit_usage(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_sub public.tenant_subscriptions%rowtype;
  v_limit integer := 50;
  v_period_start date := date_trunc('month',now())::date;
  v_used integer := 0;
begin
  if p_tenant_id is null then raise exception 'TENANT_REQUIRED'; end if;
  select * into v_sub from public.tenant_subscriptions
  where tenant_id=p_tenant_id and is_active=true and status in ('ACTIVE','TRIAL')
  order by updated_at desc,created_at desc limit 1;
  if found then
    if v_sub.package_code='SYSTEM' then v_limit:=100000000;
    elsif v_sub.status='TRIAL' and v_sub.trial_expires_at>now() then
      v_limit:=250; v_period_start:=coalesce(v_sub.trial_started_at,v_sub.created_at)::date;
    elsif v_sub.status='ACTIVE' and (v_sub.paid_expires_at is null or v_sub.paid_expires_at>now()) then
      v_limit:=case upper(v_sub.package_code) when 'GROWTH' then 500 when 'BUSINESS_PRO' then 2000 when 'BUSINESS PRO' then 2000 when 'ENTERPRISE' then 10000 else 50 end;
    end if;
  end if;
  insert into public.sabi_ai_credit_periods(tenant_id,period_start,included_credits,consumed_credits)
  values(p_tenant_id,v_period_start,v_limit,0)
  on conflict(tenant_id,period_start) do update set included_credits=excluded.included_credits,updated_at=now();
  select consumed_credits into v_used from public.sabi_ai_credit_periods
  where tenant_id=p_tenant_id and period_start=v_period_start;
  return jsonb_build_object('included',v_limit,'used',coalesce(v_used,0),'remaining',greatest(0,v_limit-coalesce(v_used,0)),'period_start',v_period_start);
end;
$$;
revoke all on function public.sabi_get_ai_credit_usage(uuid) from public,anon,authenticated;
grant execute on function public.sabi_get_ai_credit_usage(uuid) to service_role;