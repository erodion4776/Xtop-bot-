-- Durable, tenant-isolated business memory for Sabi merchant AI.
-- Only verified active members of a tenant may manage its memories.

create table if not exists public.tenant_ai_memories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  memory_key text not null check (char_length(memory_key) between 1 and 120),
  memory_value text not null check (char_length(memory_value) between 3 and 1200),
  category text not null default 'general'
    check (category in ('general', 'brand_voice', 'fulfilment', 'hours', 'policies', 'customer_service', 'operations', 'marketing')),
  is_active boolean not null default true,
  created_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, memory_key)
);

create index if not exists tenant_ai_memories_active_lookup_idx
  on public.tenant_ai_memories (tenant_id, is_active, updated_at desc);

alter table public.tenant_ai_memories enable row level security;

grant select, insert, update, delete on table public.tenant_ai_memories to authenticated;

drop policy if exists "Merchants manage their own Sabi AI memories" on public.tenant_ai_memories;
create policy "Merchants manage their own Sabi AI memories"
  on public.tenant_ai_memories
  for all
  to authenticated
  using (public.sabi_is_active_tenant_member(tenant_id))
  with check (public.sabi_is_active_tenant_member(tenant_id));

comment on table public.tenant_ai_memories is
  'Merchant-approved durable business facts and operating instructions for Sabi AI; isolated by tenant.';
