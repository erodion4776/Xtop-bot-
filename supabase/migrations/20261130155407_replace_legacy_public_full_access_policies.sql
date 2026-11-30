-- Replace legacy PUBLIC/anon full-access policies with least-privilege access.
-- All WhatsApp and admin Edge Functions use service_role and remain unaffected.
-- The Android admin app uses Supabase Auth plus admin_memberships.

-- Sensitive customer and order data: admin-only reads and controlled status updates.
drop policy if exists "Full access" on public.bot_orders;
drop policy if exists "Full access" on public.quotations;

create policy "Active admins can read quotations"
on public.quotations for select to authenticated
using (exists (
  select 1 from public.admin_memberships am
  where am.user_id = (select auth.uid())
    and am.is_active = true
    and am.role in ('SUPER_ADMIN','ADMIN')
));
create policy "Active admins can update quotations"
on public.quotations for update to authenticated
using (exists (
  select 1 from public.admin_memberships am
  where am.user_id = (select auth.uid())
    and am.is_active = true
    and am.role in ('SUPER_ADMIN','ADMIN')
))
with check (exists (
  select 1 from public.admin_memberships am
  where am.user_id = (select auth.uid())
    and am.is_active = true
    and am.role in ('SUPER_ADMIN','ADMIN')
));

create policy "Active admins can read contacts"
on public.contacts for select to authenticated
using (exists (
  select 1 from public.admin_memberships am
  where am.user_id = (select auth.uid())
    and am.is_active = true
    and am.role in ('SUPER_ADMIN','ADMIN')
));
create policy "Active admins can read messages"
on public.messages for select to authenticated
using (exists (
  select 1 from public.admin_memberships am
  where am.user_id = (select auth.uid())
    and am.is_active = true
    and am.role in ('SUPER_ADMIN','ADMIN')
));

-- These tables are accessed only by trusted Edge Functions.
drop policy if exists "Allow service role full access det" on public.demo_entry_tokens;
drop policy if exists "svc_det" on public.demo_entry_tokens;
drop policy if exists "full_select_dns_checks" on public.dns_checks;
drop policy if exists "full_select_domain_searches" on public.domain_searches;
drop policy if exists "full_access_flight_searches" on public.flight_searches;
drop policy if exists "Full access" on public.game_achievements;
drop policy if exists "Full access" on public.game_answers;
drop policy if exists "Full access" on public.game_leaderboards;
drop policy if exists "Full access" on public.game_questions;
drop policy if exists "Full access" on public.game_scores;
drop policy if exists "Full access" on public.game_sessions;
drop policy if exists "Full access" on public.games;
drop policy if exists "Full access" on public.user_game_stats;
drop policy if exists "full_magazine_assets" on public.magazine_assets;
drop policy if exists "Full access" on public.magazine_config;
drop policy if exists "full_magazine_pages" on public.magazine_pages;
drop policy if exists "full_magazines" on public.magazines;

-- Public catalogue data remains readable, but cannot be modified by visitors.
drop policy if exists "Full access" on public.demos;
create policy "Anyone can read published demo directory"
on public.demos for select to anon, authenticated
using (true);

drop policy if exists "Full access" on public.pricing_packages;
create policy "Anyone can read active pricing packages"
on public.pricing_packages for select to anon, authenticated
using (coalesce(is_active, true) = true);

drop policy if exists "Full access" on public.services;
create policy "Anyone can read active services"
on public.services for select to anon, authenticated
using (coalesce(is_active, true) = true);
