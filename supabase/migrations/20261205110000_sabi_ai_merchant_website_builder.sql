-- AI-generated merchant websites with one-time free and monthly paid edit allowances.
create table if not exists public.sabi_merchant_website_pages (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  page_data jsonb not null default '{}'::jsonb,
  is_published boolean not null default true,
  free_edits_remaining integer not null default 10 check (free_edits_remaining between 0 and 10),
  paid_edits_remaining integer not null default 0 check (paid_edits_remaining between 0 and 40),
  paid_edit_period_start date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.sabi_merchant_website_revisions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  page_data jsonb not null,
  prompt text,
  change_type text not null check (change_type in ('INITIAL_GENERATION','AI_EDIT','RESTORE')),
  created_at timestamptz not null default now()
);
create index if not exists sabi_merchant_website_revisions_tenant_created_idx on public.sabi_merchant_website_revisions(tenant_id, created_at desc);
alter table public.sabi_merchant_website_pages enable row level security;
alter table public.sabi_merchant_website_revisions enable row level security;
revoke all on public.sabi_merchant_website_pages from anon, authenticated;
revoke all on public.sabi_merchant_website_revisions from anon, authenticated;
grant all on public.sabi_merchant_website_pages to service_role;
grant all on public.sabi_merchant_website_revisions to service_role;
create or replace function public.sabi_consume_website_edit(p_tenant_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_paid boolean; v_page public.sabi_merchant_website_pages%rowtype; v_period date := date_trunc('month', now())::date;
begin
  select exists(select 1 from public.sabi_subscription_payments p where p.tenant_id=p_tenant_id and p.status='PAID' and p.expires_at>now()) into v_paid;
  insert into public.sabi_merchant_website_pages(tenant_id) values(p_tenant_id) on conflict(tenant_id) do nothing;
  select * into v_page from public.sabi_merchant_website_pages where tenant_id=p_tenant_id for update;
  if v_paid then
    if v_page.paid_edit_period_start is distinct from v_period then
      update public.sabi_merchant_website_pages set paid_edit_period_start=v_period,paid_edits_remaining=40,updated_at=now() where tenant_id=p_tenant_id returning * into v_page;
    end if;
    if v_page.paid_edits_remaining<=0 then return jsonb_build_object('allowed',false,'plan','PAID','remaining',0,'message','Your 40 monthly AI website edits have been used. Your allowance renews next billing month.'); end if;
    update public.sabi_merchant_website_pages set paid_edits_remaining=paid_edits_remaining-1,updated_at=now() where tenant_id=p_tenant_id returning * into v_page;
    return jsonb_build_object('allowed',true,'plan','PAID','remaining',v_page.paid_edits_remaining,'period_start',v_page.paid_edit_period_start);
  end if;
  if v_page.free_edits_remaining<=0 then return jsonb_build_object('allowed',false,'plan','FREE','remaining',0,'message','Your 10 one-time free AI website edits have been used. Subscribe to continue editing your website.'); end if;
  update public.sabi_merchant_website_pages set free_edits_remaining=free_edits_remaining-1,updated_at=now() where tenant_id=p_tenant_id returning * into v_page;
  return jsonb_build_object('allowed',true,'plan','FREE','remaining',v_page.free_edits_remaining);
end; $$;
revoke all on function public.sabi_consume_website_edit(uuid) from public,anon,authenticated;
grant execute on function public.sabi_consume_website_edit(uuid) to service_role;
create or replace function public.sabi_refund_website_edit(p_tenant_id uuid,p_plan text)
returns void language plpgsql security definer set search_path=public as $$
begin
 if p_plan='PAID' then update public.sabi_merchant_website_pages set paid_edits_remaining=least(40,paid_edits_remaining+1),updated_at=now() where tenant_id=p_tenant_id and paid_edit_period_start=date_trunc('month',now())::date;
 else update public.sabi_merchant_website_pages set free_edits_remaining=least(10,free_edits_remaining+1),updated_at=now() where tenant_id=p_tenant_id; end if;
end; $$;
revoke all on function public.sabi_refund_website_edit(uuid,text) from public,anon,authenticated;
grant execute on function public.sabi_refund_website_edit(uuid,text) to service_role;
create or replace function public.sabi_get_public_merchant_website_page(p_slug text)
returns jsonb language sql stable security definer set search_path=public as $$
 select w.page_data from public.tenants t join public.sabi_merchant_website_pages w on w.tenant_id=t.id
 where lower(t.slug)=lower(trim(p_slug)) and t.is_active=true and w.is_published=true limit 1;
$$;
revoke all on function public.sabi_get_public_merchant_website_page(text) from public;
grant execute on function public.sabi_get_public_merchant_website_page(text) to anon,authenticated;
