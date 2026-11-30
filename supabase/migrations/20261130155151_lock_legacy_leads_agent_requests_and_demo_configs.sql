-- Protect legacy sales leads, agent requests and demo configuration.
-- WhatsApp Edge Functions use the service role. The Android admin client uses
-- Supabase Auth and is restricted to active XTOP administrators.

drop policy if exists "Allow all access to agent_requests" on public.agent_requests;
drop policy if exists "Full access" on public.agent_requests;
drop policy if exists "Allow all access to leads" on public.leads;
drop policy if exists "Full access" on public.leads;

drop policy if exists "Allow service role full access bdc" on public.business_demo_configs;
drop policy if exists "svc_bdc" on public.business_demo_configs;

create policy "Active admins can read agent requests"
on public.agent_requests for select to authenticated
using (exists (
  select 1 from public.admin_memberships am
  where am.user_id = (select auth.uid())
    and am.is_active = true
    and am.role in ('SUPER_ADMIN', 'ADMIN')
));

create policy "Active admins can update agent requests"
on public.agent_requests for update to authenticated
using (exists (
  select 1 from public.admin_memberships am
  where am.user_id = (select auth.uid())
    and am.is_active = true
    and am.role in ('SUPER_ADMIN', 'ADMIN')
))
with check (exists (
  select 1 from public.admin_memberships am
  where am.user_id = (select auth.uid())
    and am.is_active = true
    and am.role in ('SUPER_ADMIN', 'ADMIN')
));

create policy "Active admins can read sales leads"
on public.leads for select to authenticated
using (exists (
  select 1 from public.admin_memberships am
  where am.user_id = (select auth.uid())
    and am.is_active = true
    and am.role in ('SUPER_ADMIN', 'ADMIN')
));

create policy "Active admins can update sales leads"
on public.leads for update to authenticated
using (exists (
  select 1 from public.admin_memberships am
  where am.user_id = (select auth.uid())
    and am.is_active = true
    and am.role in ('SUPER_ADMIN', 'ADMIN')
))
with check (exists (
  select 1 from public.admin_memberships am
  where am.user_id = (select auth.uid())
    and am.is_active = true
    and am.role in ('SUPER_ADMIN', 'ADMIN')
));

-- business_demo_configs is accessed only by trusted Edge Functions.
-- No anon/authenticated policies are intentionally created.