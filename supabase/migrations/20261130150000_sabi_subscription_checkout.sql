create table if not exists public.sabi_subscription_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  package_code text not null check (package_code in ('GROWTH','BUSINESS_PRO','ENTERPRISE')),
  package_name text not null,
  billing_cycle text not null check (billing_cycle in ('monthly','annual')),
  amount_ngn numeric(12,2) not null check (amount_ngn > 0),
  currency text not null default 'NGN',
  reference text not null unique,
  status text not null default 'PENDING' check (status in ('PENDING','PAID','FAILED')),
  paystack_transaction_id text,
  paid_at timestamptz,
  expires_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sabi_subscription_payments_tenant
  on public.sabi_subscription_payments(tenant_id, created_at desc);

alter table public.sabi_subscription_payments enable row level security;
revoke all on public.sabi_subscription_payments from anon, authenticated;
grant all on public.sabi_subscription_payments to service_role;

alter table public.tenant_subscriptions
  add column if not exists billing_cycle text
    check (billing_cycle is null or billing_cycle in ('monthly','annual')),
  add column if not exists paid_amount_ngn numeric(12,2);

create or replace function public.activate_sabi_starter(p_tenant_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare v_subscription_id uuid;
begin
  perform 1 from public.tenants where id = p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND'; end if;

  if exists (
    select 1 from public.tenant_subscriptions
    where tenant_id = p_tenant_id
      and is_active = true
      and status in ('ACTIVE','TRIAL','GRACE_PERIOD')
      and package_code <> 'STARTER'
      and (paid_expires_at is null or paid_expires_at > now())
  ) then raise exception 'ACTIVE_PAID_SUBSCRIPTION_EXISTS'; end if;

  update public.tenant_subscriptions set is_active = false, updated_at = now()
  where tenant_id = p_tenant_id and is_active = true;

  insert into public.tenant_subscriptions (
    tenant_id, package_code, package_name, status, monthly_fee_ngn,
    currency, is_active, created_at, updated_at
  ) values (p_tenant_id, 'STARTER', 'Starter', 'ACTIVE', 0, 'NGN', true, now(), now())
  returning id into v_subscription_id;

  return jsonb_build_object('success', true, 'subscription_id', v_subscription_id);
end;
$$;

revoke all on function public.activate_sabi_starter(uuid) from public, anon, authenticated;
grant execute on function public.activate_sabi_starter(uuid) to service_role;

create or replace function public.activate_sabi_subscription(
  p_payment_id uuid,
  p_paid_at timestamptz,
  p_transaction_id text,
  p_expires_at timestamptz,
  p_monthly_fee_ngn numeric,
  p_billing_cycle text,
  p_paid_amount_ngn numeric
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_payment public.sabi_subscription_payments%rowtype;
  v_subscription_id uuid;
begin
  select * into v_payment from public.sabi_subscription_payments
  where id = p_payment_id for update;

  if not found then raise exception 'SUBSCRIPTION_PAYMENT_NOT_FOUND'; end if;
  if v_payment.status = 'PAID' then
    return jsonb_build_object('success', true, 'already_activated', true);
  end if;
  if v_payment.status <> 'PENDING' then raise exception 'SUBSCRIPTION_PAYMENT_NOT_PENDING'; end if;
  if p_billing_cycle not in ('monthly','annual') or p_paid_amount_ngn <= 0 then
    raise exception 'INVALID_SUBSCRIPTION_BILLING_DATA';
  end if;

  perform 1 from public.tenants where id = v_payment.tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND'; end if;

  update public.tenant_subscriptions set is_active = false, updated_at = now()
  where tenant_id = v_payment.tenant_id and is_active = true;

  insert into public.tenant_subscriptions (
    tenant_id, package_code, package_name, status,
    paid_started_at, paid_expires_at, monthly_fee_ngn, currency,
    is_active, billing_cycle, paid_amount_ngn, created_at, updated_at
  ) values (
    v_payment.tenant_id, v_payment.package_code, v_payment.package_name,
    'ACTIVE', p_paid_at, p_expires_at, p_monthly_fee_ngn, 'NGN',
    true, p_billing_cycle, p_paid_amount_ngn, now(), now()
  ) returning id into v_subscription_id;

  update public.sabi_subscription_payments set status = 'PAID',
    paystack_transaction_id = p_transaction_id, paid_at = p_paid_at,
    expires_at = p_expires_at, updated_at = now()
  where id = v_payment.id;

  return jsonb_build_object('success', true, 'subscription_id', v_subscription_id,
    'package_code', v_payment.package_code, 'expires_at', p_expires_at);
end;
$$;

revoke all on function public.activate_sabi_subscription(uuid,timestamptz,text,timestamptz,numeric,text,numeric) from public, anon, authenticated;
grant execute on function public.activate_sabi_subscription(uuid,timestamptz,text,timestamptz,numeric,text,numeric) to service_role;
