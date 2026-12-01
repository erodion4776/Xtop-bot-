CREATE OR REPLACE FUNCTION public.sabi_confirm_marketplace_checkout_payment(p_reference text, p_paystack_transaction_id text, p_paid_amount numeric, p_currency text DEFAULT 'NGN'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_checkout public.sabi_marketplace_checkouts%rowtype;
  v_child record;
  v_count integer:=0;
begin
  if coalesce(trim(p_reference),'')='' or coalesce(trim(p_paystack_transaction_id),'')='' or p_paid_amount is null or p_paid_amount<=0 then
    raise exception 'Invalid marketplace payment confirmation';
  end if;
  select * into v_checkout from public.sabi_marketplace_checkouts
  where reference=p_reference for update;
  if not found then raise exception 'Marketplace checkout reference not found'; end if;
  if upper(coalesce(p_currency,''))<>upper(v_checkout.currency) then raise exception 'Marketplace payment currency mismatch'; end if;
  if round(p_paid_amount,2)<>round(v_checkout.expected_amount,2) then raise exception 'Marketplace payment amount mismatch'; end if;
  if v_checkout.status='CANCELLED' or v_checkout.status='EXPIRED' then raise exception 'This marketplace checkout is no longer payable'; end if;
  if v_checkout.status='PAID' then
    if v_checkout.paystack_transaction_id is distinct from p_paystack_transaction_id then
      raise exception 'Checkout already confirmed with another transaction';
    end if;
    return jsonb_build_object('success',true,'payment_confirmed',true,'already_confirmed',true,'checkout_id',v_checkout.id);
  end if;
  if v_checkout.status<>'PENDING' then raise exception 'Marketplace checkout is not pending'; end if;

  for v_child in
    select co.checkout_id,co.tenant_id,co.order_id,co.item_subtotal,co.delivery_fee,
      co.commission_amount,co.merchant_payout_amount,co.merchant_name,
      o.status as order_status,pi.id as intent_id,pi.reference as child_reference
    from public.sabi_marketplace_checkout_orders co
    join public.tenant_orders o on o.id=co.order_id and o.tenant_id=co.tenant_id
    join public.tenant_order_payment_intents pi on pi.order_id=o.id and pi.tenant_id=o.tenant_id
      and pi.metadata->>'checkout_id'=v_checkout.id::text
    where co.checkout_id=v_checkout.id
    order by co.tenant_id
    for update of o,pi
  loop
    if v_child.order_status='CANCELLED' then raise exception 'A seller order has been cancelled'; end if;
    update public.tenant_orders set payment_status='PAID',payment_reference=p_reference,
      paid_at=coalesce(paid_at,now()),updated_at=now()
    where id=v_child.order_id and tenant_id=v_child.tenant_id;
    update public.tenant_order_payment_intents set status='COMPLETED',
      paystack_transaction_id=p_paystack_transaction_id,paystack_status='success',
      completed_at=coalesce(completed_at,now()),updated_at=now()
    where id=v_child.intent_id;
    insert into public.sabi_marketplace_paystack_allocations(
      checkout_id,tenant_id,order_id,payment_reference,paystack_transaction_id,
      commission_basis_amount,merchant_commission_amount,delivery_fee,
      merchant_payout_amount,currency,settlement_status,metadata
    ) values (
      v_checkout.id,v_child.tenant_id,v_child.order_id,p_reference,p_paystack_transaction_id,
      v_child.item_subtotal+v_child.delivery_fee,v_child.commission_amount,v_child.delivery_fee,
      v_child.merchant_payout_amount,v_checkout.currency,'PENDING',
      jsonb_build_object(
        'merchant_name',v_child.merchant_name,
        'settlement_method','PAYSTACK_DYNAMIC_SPLIT',
        'commission_payer','MERCHANT',
        'commission_basis','ITEM_SUBTOTAL_PLUS_DELIVERY'
      )
    ) on conflict(order_id) do nothing;
    v_count:=v_count+1;
  end loop;

  if v_count=0 or v_count<>(select count(*) from public.sabi_marketplace_checkout_orders where checkout_id=v_checkout.id) then
    raise exception 'Marketplace checkout seller orders are incomplete';
  end if;

  update public.sabi_marketplace_checkouts set status='PAID',payment_status='PAID',
    paystack_transaction_id=p_paystack_transaction_id,paystack_status='success',
    paid_at=coalesce(paid_at,now()),updated_at=now()
  where id=v_checkout.id;

  return jsonb_build_object('success',true,'payment_confirmed',true,'checkout_id',v_checkout.id,'seller_orders_confirmed',v_count);
end;
$function$;

CREATE OR REPLACE FUNCTION public.sabi_create_marketplace_checkout(p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_email text, p_delivery_address text, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_result jsonb;
  v_checkout_id uuid;
  v_seller record;
  v_seller_commission numeric(14,2);
  v_commission_total numeric(14,2):=0;
  v_subtotal numeric(14,2):=0;
  v_delivery numeric(14,2):=0;
  v_service numeric(14,2):=50;
  v_pre_fee numeric(14,2);
  v_fixed_fee_kobo numeric(14,0);
  v_processing_fee_kobo numeric(14,0);
  v_processing numeric(14,2);
  v_expected numeric(14,2);
  v_orders jsonb;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 30 then
    raise exception 'Cart must contain between 1 and 30 products';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) item
    join public.products p on p.id = (item.value->>'product_id')::uuid
    join public.tenants t on t.id = p.tenant_id
    where t.shipping_enabled is distinct from true
  ) then
    raise exception 'MARKETPLACE_SELLER_DELIVERY_NOT_CONFIGURED';
  end if;

  v_result := public.sabi_create_marketplace_checkout_legacy_20261124(
    p_items,p_customer_name,p_customer_phone,p_customer_email,p_delivery_address,p_notes
  );
  v_checkout_id := (v_result->>'checkout_id')::uuid;

  for v_seller in
    select co.tenant_id,co.order_id,co.item_subtotal,co.delivery_fee
    from public.sabi_marketplace_checkout_orders co
    where co.checkout_id=v_checkout_id
    order by co.tenant_id
  loop
    v_seller_commission := least(
      case
        when v_seller.item_subtotal+v_seller.delivery_fee < 1000 then 20
        when v_seller.item_subtotal+v_seller.delivery_fee <= 2500 then 70
        when v_seller.item_subtotal+v_seller.delivery_fee < 10000 then 130
        else 250
      end,
      v_seller.item_subtotal+v_seller.delivery_fee
    );
    update public.sabi_marketplace_checkout_orders
      set commission_amount=v_seller_commission,
          merchant_payout_amount=greatest(0,v_seller.item_subtotal+v_seller.delivery_fee-v_seller_commission)
      where checkout_id=v_checkout_id and tenant_id=v_seller.tenant_id;
    v_subtotal:=v_subtotal+v_seller.item_subtotal;
    v_delivery:=v_delivery+v_seller.delivery_fee;
    v_commission_total:=v_commission_total+v_seller_commission;
  end loop;

  v_pre_fee:=v_subtotal+v_delivery+v_service;
  v_fixed_fee_kobo:=case when v_pre_fee>=2500 then 10000 else 0 end;
  v_processing_fee_kobo:=ceil(((v_pre_fee*100*0.015)+v_fixed_fee_kobo)/0.985);
  if v_pre_fee<2500 and (v_pre_fee*100+v_processing_fee_kobo)>=250000 then
    v_fixed_fee_kobo:=10000;
    v_processing_fee_kobo:=ceil(((v_pre_fee*100*0.015)+v_fixed_fee_kobo)/0.985);
  end if;
  v_processing_fee_kobo:=least(v_processing_fee_kobo,200000);
  v_processing:=v_processing_fee_kobo/100.0;
  v_expected:=v_subtotal+v_delivery+v_service+v_processing;

  update public.sabi_marketplace_checkouts set
    item_subtotal=v_subtotal,delivery_total=v_delivery,commission_total=v_commission_total,
    customer_service_fee=v_service,paystack_processing_fee=v_processing,expected_amount=v_expected,
    metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
      'commission_payer','MERCHANT','commission_basis','ITEM_SUBTOTAL_PLUS_DELIVERY',
      'settlement_method','PAYSTACK_DYNAMIC_SPLIT'
    ),updated_at=now()
  where id=v_checkout_id;

  select coalesce(jsonb_agg(
    entry || jsonb_build_object(
      'subtotal',co.item_subtotal,'delivery_fee',co.delivery_fee,
      'commission',co.commission_amount,'merchant_payout',co.merchant_payout_amount
    ) order by co.tenant_id
  ),'[]'::jsonb)
  into v_orders
  from jsonb_array_elements(coalesce(v_result->'orders','[]'::jsonb)) entry
  join public.sabi_marketplace_checkout_orders co
    on co.checkout_id=v_checkout_id and co.tenant_id=(entry->>'tenant_id')::uuid;

  return jsonb_set(v_result,'{orders}',v_orders,true) || jsonb_build_object(
    'item_subtotal',v_subtotal,'delivery_total',v_delivery,'commission_total',v_commission_total,
    'customer_service_fee',v_service,'marketplace_fee_total',v_service,
    'paystack_processing_fee',v_processing,'expected_amount',v_expected
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.sabi_create_marketplace_checkout(p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_email text, p_delivery_address text, p_notes text, p_delivery_quote_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_quote public.sabi_marketplace_delivery_quotes%rowtype;
  v_result jsonb;
  v_signature text;
  v_checkout_id uuid;
  v_seller record;
  v_fee numeric(14,2);
  v_commission_basis numeric(14,2);
  v_seller_commission numeric(14,2);
  v_delivery_total numeric(14,2):=0;
  v_subtotal numeric(14,2):=0;
  v_commission numeric(14,2):=0;
  v_service numeric(14,2):=50;
  v_pre_fee numeric(14,2);
  v_fixed_fee_kobo numeric(14,0);
  v_processing_fee_kobo numeric(14,0);
  v_processing numeric(14,2);
  v_expected numeric(14,2);
  v_orders jsonb;
begin
  if p_delivery_quote_id is null then raise exception 'DELIVERY_QUOTE_REQUIRED'; end if;
  select * into v_quote
  from public.sabi_marketplace_delivery_quotes
  where id=p_delivery_quote_id
  for update;
  if not found or v_quote.used_at is not null or v_quote.expires_at <= now()
     or v_quote.delivery_address <> left(trim(coalesce(p_delivery_address,'')),1000) then
    raise exception 'DELIVERY_QUOTE_EXPIRED';
  end if;

  select encode(extensions.digest(convert_to(
    (select string_agg((value->>'product_id') || ':' || (value->>'quantity'), '|' order by value->>'product_id')
     from jsonb_array_elements(p_items)), 'UTF8'), 'sha256'),'hex')
  into v_signature;
  if v_signature is distinct from v_quote.cart_signature then
    raise exception 'DELIVERY_QUOTE_CART_MISMATCH';
  end if;

  v_result := public.sabi_create_marketplace_checkout(
    p_items,p_customer_name,p_customer_phone,p_customer_email,p_delivery_address,p_notes
  );
  v_checkout_id := (v_result->>'checkout_id')::uuid;

  for v_seller in
    select co.tenant_id,co.order_id,co.item_subtotal
    from public.sabi_marketplace_checkout_orders co
    where co.checkout_id=v_checkout_id
    order by co.tenant_id
  loop
    select (entry->>'delivery_fee')::numeric into v_fee
    from jsonb_array_elements(v_quote.delivery_fees) entry
    where entry->>'tenant_id'=v_seller.tenant_id::text;
    if v_fee is null or v_fee < 0 or v_fee > 100000000 then
      raise exception 'DELIVERY_QUOTE_SELLER_MISSING';
    end if;

    v_commission_basis:=v_seller.item_subtotal+v_fee;
    v_seller_commission:=least(
      case
        when v_commission_basis < 1000 then 20
        when v_commission_basis <= 2500 then 70
        when v_commission_basis < 10000 then 130
        else 250
      end,
      v_commission_basis
    );

    update public.sabi_marketplace_checkout_orders
      set delivery_fee=v_fee,commission_amount=v_seller_commission,
          merchant_payout_amount=greatest(0,v_commission_basis-v_seller_commission)
      where checkout_id=v_checkout_id and tenant_id=v_seller.tenant_id;

    update public.tenant_orders
      set delivery_fee=v_fee,total=subtotal+v_fee,shipping_required=(v_fee>0),
          shipping_payment_required=false,shipping_payment_status='NOT_REQUIRED',
          updated_at=now()
      where id=v_seller.order_id and tenant_id=v_seller.tenant_id;

    update public.tenant_order_payment_intents
      set expected_amount=v_seller.item_subtotal+v_fee,
          metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('delivery_quote_id',p_delivery_quote_id)
      where order_id=v_seller.order_id and tenant_id=v_seller.tenant_id
        and metadata->>'purpose'='SABI_MARKETPLACE_CHILD_ORDER';

    v_delivery_total:=v_delivery_total+v_fee;
    v_subtotal:=v_subtotal+v_seller.item_subtotal;
    v_commission:=v_commission+v_seller_commission;
  end loop;

  v_pre_fee:=v_subtotal+v_delivery_total+v_service;
  v_fixed_fee_kobo:=case when v_pre_fee>=2500 then 10000 else 0 end;
  v_processing_fee_kobo:=ceil(((v_pre_fee*100*0.015)+v_fixed_fee_kobo)/0.985);
  if v_pre_fee<2500 and (v_pre_fee*100+v_processing_fee_kobo)>=250000 then
    v_fixed_fee_kobo:=10000;
    v_processing_fee_kobo:=ceil(((v_pre_fee*100*0.015)+v_fixed_fee_kobo)/0.985);
  end if;
  v_processing_fee_kobo:=least(v_processing_fee_kobo,200000);
  v_processing:=v_processing_fee_kobo/100.0;
  v_expected:=v_subtotal+v_delivery_total+v_service+v_processing;

  update public.sabi_marketplace_checkouts set
    item_subtotal=v_subtotal,delivery_total=v_delivery_total,commission_total=v_commission,
    customer_service_fee=v_service,paystack_processing_fee=v_processing,expected_amount=v_expected,
    metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
      'delivery_quote_id',p_delivery_quote_id,'delivery_calculation','GEOAPIFY_ROAD_DISTANCE',
      'commission_payer','MERCHANT','commission_basis','ITEM_SUBTOTAL_PLUS_DELIVERY',
      'settlement_method','PAYSTACK_DYNAMIC_SPLIT'
    ),updated_at=now()
  where id=v_checkout_id;

  select coalesce(jsonb_agg(
    entry || jsonb_build_object(
      'subtotal',co.item_subtotal,'delivery_fee',co.delivery_fee,
      'commission',co.commission_amount,'merchant_payout',co.merchant_payout_amount
    ) order by co.tenant_id
  ),'[]'::jsonb)
  into v_orders
  from jsonb_array_elements(coalesce(v_result->'orders','[]'::jsonb)) entry
  join public.sabi_marketplace_checkout_orders co
    on co.checkout_id=v_checkout_id and co.tenant_id=(entry->>'tenant_id')::uuid;

  update public.sabi_marketplace_delivery_quotes set used_at=now()
  where id=p_delivery_quote_id and used_at is null;

  return jsonb_set(v_result,'{orders}',v_orders,true) || jsonb_build_object(
    'item_subtotal',v_subtotal,'delivery_total',v_delivery_total,
    'commission_total',v_commission,'customer_service_fee',v_service,
    'marketplace_fee_total',v_service,
    'paystack_processing_fee',v_processing,'expected_amount',v_expected,
    'delivery_quote_id',p_delivery_quote_id
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.sabi_quote_marketplace_checkout(p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_item_count integer;
  v_valid_count integer;
  v_subtotal numeric(14,2);
  v_delivery numeric(14,2);
  v_commission numeric(14,2);
  v_service numeric(14,2):=50;
  v_pre_fee numeric(14,2);
  v_fixed_fee_kobo numeric(14,0);
  v_processing_fee_kobo numeric(14,0);
  v_processing numeric(14,2);
  v_total numeric(14,2);
  v_sellers jsonb;
begin
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>30 then
    raise exception 'Cart must contain between 1 and 30 products';
  end if;
  select count(*) into v_item_count from jsonb_array_elements(p_items);
  if (select count(distinct (value->>'product_id')::uuid) from jsonb_array_elements(p_items))<>v_item_count then
    raise exception 'Duplicate product rows are not allowed in cart';
  end if;
  if exists(select 1 from jsonb_array_elements(p_items) j
    where coalesce(j.value->>'product_id','')='' or
      coalesce(j.value->>'quantity','') !~ '^[0-9]+$' or
      (j.value->>'quantity')::integer not between 1 and 100) then
    raise exception 'Invalid product or quantity in cart';
  end if;

  with requested as (
    select (value->>'product_id')::uuid product_id,(value->>'quantity')::integer quantity
    from jsonb_array_elements(p_items)
  )
  select count(*) into v_valid_count
  from requested r
  join public.products p on p.id=r.product_id
  join public.tenants t on t.id=p.tenant_id
  join public.sabi_marketplace_settings ms on ms.tenant_id=t.id and ms.is_published=true
  where p.status='ACTIVE' and p.is_active=true and p.price is not null and p.price>0
    and p.stock_quantity>=r.quantity and t.is_active=true and t.is_system=false
    and nullif(t.paystack_subaccount_code,'') is not null
    and t.paystack_subaccount_status='VERIFIED' and t.paystack_subaccount_verified_at is not null;
  if v_valid_count<>v_item_count then
    raise exception 'A product is unavailable or one of its sellers is not ready for marketplace checkout';
  end if;

  with requested as (
    select (value->>'product_id')::uuid product_id,(value->>'quantity')::integer quantity
    from jsonb_array_elements(p_items)
  ), seller_totals as (
    select t.id tenant_id,coalesce(t.business_name,t.name,'Merchant') merchant_name,
      sum(round(p.price*r.quantity,2))::numeric(14,2) item_subtotal,
      (case when t.shipping_enabled then coalesce(t.shipping_fee,0) else 0 end)::numeric(14,2) delivery_fee,
      least(
        case
          when sum(round(p.price*r.quantity,2)) + (case when t.shipping_enabled then coalesce(t.shipping_fee,0) else 0 end) < 1000 then 20
          when sum(round(p.price*r.quantity,2)) + (case when t.shipping_enabled then coalesce(t.shipping_fee,0) else 0 end) <= 2500 then 70
          when sum(round(p.price*r.quantity,2)) + (case when t.shipping_enabled then coalesce(t.shipping_fee,0) else 0 end) < 10000 then 130
          else 250
        end,
        sum(round(p.price*r.quantity,2)) + (case when t.shipping_enabled then coalesce(t.shipping_fee,0) else 0 end)
      )::numeric(14,2) commission_amount
    from requested r join public.products p on p.id=r.product_id
    join public.tenants t on t.id=p.tenant_id
    group by t.id,t.business_name,t.name,t.shipping_enabled,t.shipping_fee
  )
  select coalesce(sum(item_subtotal),0),coalesce(sum(delivery_fee),0),
    coalesce(sum(commission_amount),0),
    coalesce(jsonb_agg(jsonb_build_object(
      'tenant_id',tenant_id,'merchant_name',merchant_name,'item_subtotal',item_subtotal,
      'delivery_fee',delivery_fee,'commission_amount',commission_amount,
      'merchant_payout_amount',greatest(0,item_subtotal+delivery_fee-commission_amount)
    ) order by merchant_name),'[]'::jsonb)
  into v_subtotal,v_delivery,v_commission,v_sellers
  from seller_totals;

  -- The customer pays product value, delivery, the separate ₦50 service fee and Paystack processing.
  -- Merchant commission is deducted from the seller's split, not added to the customer's bill.
  v_pre_fee:=v_subtotal+v_delivery+v_service;
  v_fixed_fee_kobo:=case when v_pre_fee>=2500 then 10000 else 0 end;
  v_processing_fee_kobo:=ceil(((v_pre_fee*100*0.015)+v_fixed_fee_kobo)/0.985);
  if v_pre_fee<2500 and (v_pre_fee*100+v_processing_fee_kobo)>=250000 then
    v_fixed_fee_kobo:=10000;
    v_processing_fee_kobo:=ceil(((v_pre_fee*100*0.015)+v_fixed_fee_kobo)/0.985);
  end if;
  v_processing_fee_kobo:=least(v_processing_fee_kobo,200000);
  v_processing:=v_processing_fee_kobo/100.0;
  v_total:=v_subtotal+v_delivery+v_service+v_processing;

  return jsonb_build_object(
    'success',true,'currency','NGN','seller_count',jsonb_array_length(v_sellers),
    'sellers',v_sellers,'item_subtotal',v_subtotal,'delivery_total',v_delivery,
    'commission_total',v_commission,'customer_service_fee',v_service,
    'marketplace_fee_total',v_service,
    'paystack_processing_fee',v_processing,'expected_amount',v_total
  );
end;
$function$;

revoke all on function public.sabi_quote_marketplace_checkout(jsonb) from public,anon,authenticated;
grant execute on function public.sabi_quote_marketplace_checkout(jsonb) to service_role;
