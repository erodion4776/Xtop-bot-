-- Allow authenticated members to manage only their own merchant training notes.
-- tenant_faqs already has RLS enabled and was intentionally absent from the
-- broad direct-access grant list. This adds narrowly scoped CRUD access.

grant select, insert, update, delete on table public.tenant_faqs to authenticated;

drop policy if exists "Merchants manage their own Sabi training notes" on public.tenant_faqs;
create policy "Merchants manage their own Sabi training notes"
on public.tenant_faqs
for all
to authenticated
using (public.sabi_is_active_tenant_member(tenant_id))
with check (public.sabi_is_active_tenant_member(tenant_id));
