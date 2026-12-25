alter table public.products
  add column if not exists out_of_stock_sizes text[] not null default '{}'::text[];