alter table public.sabi_merchant_website_pages add column if not exists published_page_data jsonb;
alter table public.sabi_merchant_website_pages alter column is_published set default false;
create or replace function public.sabi_get_public_merchant_website_page(p_slug text)
returns jsonb language sql stable security definer set search_path=public as $$
 select coalesce(w.published_page_data,w.page_data)
 from public.tenants t join public.sabi_merchant_website_pages w on w.tenant_id=t.id
 where lower(t.slug)=lower(trim(p_slug)) and t.is_active=true and w.is_published=true limit 1;
$$;
revoke all on function public.sabi_get_public_merchant_website_page(text) from public;
grant execute on function public.sabi_get_public_merchant_website_page(text) to anon,authenticated;