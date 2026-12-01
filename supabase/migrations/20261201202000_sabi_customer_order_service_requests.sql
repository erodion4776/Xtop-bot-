create table if not exists public.sabi_customer_order_requests (
  id uuid primary key default gen_random_uuid(),
  checkout_id uuid not null references public.sabi_marketplace_checkouts(id) on delete cascade,
  order_id uuid not null references public.tenant_orders(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  customer_user_id uuid not null references auth.users(id) on delete cascade,
  customer_email text not null,
  request_type text not null check (request_type in ('CANCELLATION','RETURN','REFUND','SUPPORT')),
  reason text not null check (char_length(reason) between 5 and 2000),
  status text not null default 'PENDING' check (status in ('PENDING','UNDER_REVIEW','APPROVED','DECLINED','COMPLETED')),
  resolution_note text,
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sabi_customer_order_requests_customer
  on public.sabi_customer_order_requests(customer_user_id, created_at desc);
create index if not exists idx_sabi_customer_order_requests_tenant_status
  on public.sabi_customer_order_requests(tenant_id, status, created_at desc);
create index if not exists idx_sabi_customer_order_requests_order
  on public.sabi_customer_order_requests(order_id, created_at desc);

create unique index if not exists uq_sabi_customer_order_active_request
  on public.sabi_customer_order_requests(order_id, request_type)
  where status in ('PENDING','UNDER_REVIEW');

alter table public.sabi_customer_order_requests enable row level security;
revoke all on public.sabi_customer_order_requests from anon, authenticated;
grant all on public.sabi_customer_order_requests to service_role;
