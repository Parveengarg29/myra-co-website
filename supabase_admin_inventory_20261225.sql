-- MYRA & CO. admin, order contact and size/colour inventory additions.
-- Safe to re-run: all schema additions use IF NOT EXISTS.

begin;

alter table public.orders
  add column if not exists customer_name text,
  add column if not exists customer_phone text,
  add column if not exists shipping_address jsonb;

alter table public.products
  add column if not exists variant_stock jsonb not null default '{}'::jsonb;

alter table public.restock_requests
  add column if not exists colour text;

create index if not exists orders_customer_email_lower_idx
  on public.orders (lower(customer_email))
  where customer_email is not null;

create index if not exists orders_paid_at_idx
  on public.orders (paid_at)
  where status = 'paid';

create index if not exists orders_archived_at_idx
  on public.orders (archived_at)
  where archived_at is not null;

create index if not exists restock_requests_product_status_idx
  on public.restock_requests (product_id, status);

create or replace function public.mark_square_order_paid(
  p_square_order_id text,
  p_square_payment_id text,
  p_customer_email text,
  p_paid_at timestamp with time zone
)
returns table(
  order_id uuid,
  order_items jsonb,
  total_amount_cents bigint,
  currency text,
  fulfillment_method text,
  buyer_email text,
  merchant_notified_at timestamp with time zone
)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_order public.orders%rowtype;
  v_item record;
  v_customer_email text := lower(nullif(trim(p_customer_email), ''));
begin
  select * into v_order
  from public.orders
  where square_order_id = p_square_order_id
  for update;

  if not found then
    return;
  end if;

  if v_order.paid_at is null then
    update public.orders
    set status = 'paid',
        paid_at = coalesce(p_paid_at, now()),
        square_payment_id = coalesce(p_square_payment_id, square_payment_id),
        customer_email = coalesce(v_customer_email, customer_email),
        customer_id = coalesce(
          customer_id,
          (
            select u.id
            from auth.users u
            where u.email_confirmed_at is not null
              and lower(u.email) = v_customer_email
            order by u.created_at asc
            limit 1
          )
        ),
        fulfillment_status = case
          when fulfillment_status = 'unfulfilled' then 'processing'
          else fulfillment_status
        end,
        fulfillment_updated_at = coalesce(fulfillment_updated_at, now())
    where id = v_order.id
    returning * into v_order;

    for v_item in
      select
        (item.value->>'product_id')::bigint as product_id,
        coalesce(
          nullif(item.value->>'variant_key', ''),
          lower(trim(coalesce(item.value->>'size', ''))) || '|' ||
          lower(trim(coalesce(item.value->>'colour', '')))
        ) as variant_key,
        sum((item.value->>'quantity')::integer)::integer as quantity
      from jsonb_array_elements(v_order.items) as item(value)
      where item.value ? 'product_id'
        and item.value ? 'quantity'
        and (item.value->>'product_id') ~ '^[0-9]+$'
        and (item.value->>'quantity') ~ '^[0-9]+$'
      group by
        (item.value->>'product_id')::bigint,
        coalesce(
          nullif(item.value->>'variant_key', ''),
          lower(trim(coalesce(item.value->>'size', ''))) || '|' ||
          lower(trim(coalesce(item.value->>'colour', '')))
        )
    loop
      update public.products
      set stock = greatest(coalesce(stock, 0) - v_item.quantity, 0),
          variant_stock = case
            when v_item.variant_key is not null
              and v_item.variant_key <> ''
              and coalesce(variant_stock, '{}'::jsonb) ? v_item.variant_key then
              jsonb_set(
                coalesce(variant_stock, '{}'::jsonb),
                array[v_item.variant_key],
                to_jsonb(greatest(
                  case
                    when coalesce(variant_stock->>v_item.variant_key, '') ~ '^[0-9]+$'
                      then (variant_stock->>v_item.variant_key)::integer
                    else 0
                  end - v_item.quantity,
                  0
                )),
                true
              )
            else coalesce(variant_stock, '{}'::jsonb)
          end
      where id = v_item.product_id;
    end loop;

    if v_order.welcome_signup_id is not null then
      update public.welcome_signups
      set redeemed_at = coalesce(redeemed_at, v_order.paid_at, now()),
          reservation_token = null,
          reserved_until = null,
          reserved_order_id = null
      where id = v_order.welcome_signup_id;
    end if;
  end if;

  return query
  select
    v_order.id,
    v_order.items,
    v_order.total_amount_cents,
    v_order.currency,
    v_order.fulfillment_method,
    coalesce(v_customer_email, v_order.customer_email),
    v_order.merchant_notified_at;
end;
$function$;

commit;
