create or replace function public.sabi_capture_abandoned_cart(
  p_product_id uuid,
  p_customer_email text,
  p_customer_name text,
  p_customer_phone text,
  p_quantity integer,
  p_checkout_url text
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_product record;
  v_cart_id uuid;
  v_email text := lower(trim(coalesce(p_customer_email, '')));
  v_phone text := nullif(regexp_replace(coalesce(p_customer_phone,''), '[^0-9]', '', 'g'), '');
  v_name text := nullif(trim(coalesce(p_customer_name,'')), '');
begin
  if v_email = '' or length(v_email) > 254
     or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'INVALID_CUSTOMER_EMAIL';
  end if;
  if v_name is not null and length(v_name) > 120 then
    raise exception 'INVALID_CUSTOMER_NAME';
  end if;
  if v_phone is not null and length(v_phone) not between 7 and 15 then
    raise exception 'INVALID_CUSTOMER_PHONE';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100 then
    raise exception 'INVALID_CART_QUANTITY';
  end if;
  if p_checkout_url is null or length(p_checkout_url) > 2048 or not (
    p_checkout_url like 'https://sabibyxtop.com.ng/%'
    or p_checkout_url like 'https://xtopbot.netlify.app/%'
  ) then
    raise exception 'INVALID_CHECKOUT_URL';
  end if;

  select p.id, p.tenant_id, p.name, p.price, p.image_url, p.slug,
         t.business_name, t.slug as business_slug
    into v_product
  from public.products p
  join public.tenants t on t.id = p.tenant_id
  where p.id = p_product_id and p.status = 'ACTIVE'
    and p.is_active = true and t.is_active = true
  limit 1;

  if not found then raise exception 'PRODUCT_NOT_AVAILABLE'; end if;

  insert into public.sabi_abandoned_carts (
    tenant_id, product_id, customer_name, customer_email, customer_phone,
    quantity, cart_snapshot, checkout_url, status, last_activity_at, updated_at
  ) values (
    v_product.tenant_id, v_product.id,
    v_name,
    v_email,
    v_phone,
    p_quantity,
    jsonb_build_object(
      'product_name', v_product.name,
      'product_price', v_product.price,
      'product_image_url', v_product.image_url,
      'product_slug', v_product.slug,
      'business_name', v_product.business_name,
      'business_slug', v_product.business_slug
    ),
    p_checkout_url, 'ACTIVE', now(), now()
  )
  on conflict (tenant_id, product_id, lower(customer_email)) where status = 'ACTIVE'
  do update set
    customer_name = excluded.customer_name,
    customer_phone = excluded.customer_phone,
    quantity = excluded.quantity,
    cart_snapshot = excluded.cart_snapshot,
    checkout_url = excluded.checkout_url,
    last_activity_at = now(),
    updated_at = now(),
    reminder_sent_at = null,
    reminder_claimed_at = null
  returning id into v_cart_id;

  return v_cart_id;
end;
$$;
revoke all on function public.sabi_capture_abandoned_cart(uuid,text,text,text,integer,text) from public;
grant execute on function public.sabi_capture_abandoned_cart(uuid,text,text,text,integer,text) to anon, authenticated, service_role;