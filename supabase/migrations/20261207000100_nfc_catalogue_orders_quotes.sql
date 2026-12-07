-- CAMPORA NFC expansion — core catalogue, checkout, quotes and fulfilment.
-- DRAFT ONLY: this file is committed to a feature branch and has NOT been applied.
-- Before applying, reconcile this migration against the production migration history
-- and confirm the backend continues to access these tables only with service_role.

create table if not exists public.nfc_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  short_description text,
  description text,
  product_type text not null default 'physical_nfc',
  image_urls jsonb not null default '[]'::jsonb,
  base_price numeric(12,2) not null default 0 check (base_price >= 0),
  currency text not null default 'INR' check (currency = 'INR'),
  min_quantity integer not null default 1 check (min_quantity > 0),
  stock_status text not null default 'made_to_order'
    check (stock_status in ('in_stock','made_to_order','out_of_stock','discontinued')),
  customization_schema jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nfc_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_id text references public.campora_customers(id) on delete set null,
  lead_id uuid,
  order_type text not null check (order_type in ('direct','quotation')),
  status text not null default 'submitted'
    check (status in ('quote_requested','quote_prepared','quote_accepted','submitted','awaiting_payment','payment_verification','paid','in_production','quality_check','ready_to_dispatch','dispatched','delivered','cancelled','rejected')),
  payment_status text not null default 'pending'
    check (payment_status in ('pending','verification_pending','paid','rejected','refunded','cancelled')),
  utr_number text,
  payment_screenshot_path text,
  payment_submitted_at timestamptz,
  payment_verified_at timestamptz,
  payment_verified_by text,
  payment_rejection_reason text,
  customer_name text not null,
  customer_email text,
  customer_phone text,
  business_name text,
  billing_address jsonb,
  shipping_address jsonb,
  google_review_url text,
  customization jsonb not null default '{}'::jsonb,
  customer_notes text,
  admin_notes text,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  shipping_amount numeric(12,2) not null default 0 check (shipping_amount >= 0),
  tax_amount numeric(12,2) not null default 0 check (tax_amount >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  currency text not null default 'INR' check (currency = 'INR'),
  requested_delivery_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nfc_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.nfc_orders(id) on delete cascade,
  product_id uuid references public.nfc_products(id) on delete set null,
  product_name_snapshot text not null,
  sku_snapshot text,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  customization jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.nfc_quote_revisions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.nfc_orders(id) on delete cascade,
  revision_number integer not null check (revision_number > 0),
  status text not null default 'draft'
    check (status in ('draft','sent','accepted','declined','superseded','expired')),
  line_items jsonb not null default '[]'::jsonb,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  shipping_amount numeric(12,2) not null default 0 check (shipping_amount >= 0),
  tax_amount numeric(12,2) not null default 0 check (tax_amount >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  currency text not null default 'INR' check (currency = 'INR'),
  terms text,
  valid_until timestamptz,
  sent_at timestamptz,
  responded_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  unique (order_id, revision_number)
);

create table if not exists public.nfc_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.nfc_orders(id) on delete cascade,
  event_type text not null,
  from_status text,
  to_status text,
  note text,
  actor_id text,
  actor_role text not null default 'admin' check (actor_role in ('admin','customer','system')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists nfc_products_active_display_idx
  on public.nfc_products (is_active, display_order, name);
create index if not exists nfc_orders_customer_created_idx
  on public.nfc_orders (customer_id, created_at desc);
create index if not exists nfc_orders_status_created_idx
  on public.nfc_orders (status, created_at desc);
create index if not exists nfc_orders_payment_status_idx
  on public.nfc_orders (payment_status);
create index if not exists nfc_order_items_order_idx
  on public.nfc_order_items (order_id);
create index if not exists nfc_quote_revisions_order_idx
  on public.nfc_quote_revisions (order_id, revision_number desc);
create index if not exists nfc_order_events_order_created_idx
  on public.nfc_order_events (order_id, created_at desc);

alter table public.nfc_products enable row level security;
alter table public.nfc_orders enable row level security;
alter table public.nfc_order_items enable row level security;
alter table public.nfc_quote_revisions enable row level security;
alter table public.nfc_order_events enable row level security;

-- All browser-facing reads/writes must go through the CAMPORA API.
-- API handlers must enforce customer ownership and requireAdmin for admin actions.
revoke all on public.nfc_products, public.nfc_orders, public.nfc_order_items,
  public.nfc_quote_revisions, public.nfc_order_events from anon, authenticated;
grant all on public.nfc_products, public.nfc_orders, public.nfc_order_items,
  public.nfc_quote_revisions, public.nfc_order_events to service_role;
