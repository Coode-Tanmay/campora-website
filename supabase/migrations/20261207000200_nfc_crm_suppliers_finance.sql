-- CAMPORA NFC expansion — admin-only CRM, suppliers and cost tracking.
-- DRAFT ONLY: this file is committed to a feature branch and has NOT been applied.
-- The API must enforce requireAdmin on every CRM/supplier/expense endpoint.

create table if not exists public.business_leads (
  id uuid primary key default gen_random_uuid(),
  business_name text not null,
  business_category text,
  location text,
  contact_person text,
  email text,
  phone text,
  whatsapp text,
  website_url text,
  instagram_url text,
  facebook_url text,
  source text,
  assigned_to text,
  interested_in text,
  estimated_quantity integer check (estimated_quantity is null or estimated_quantity > 0),
  estimated_value numeric(12,2) check (estimated_value is null or estimated_value >= 0),
  status text not null default 'new'
    check (status in ('new','contacted','follow_up_required','interested','meeting_scheduled','demo_completed','negotiation','converted','not_interested','lost')),
  next_follow_up_at timestamptz,
  converted_order_id uuid references public.nfc_orders(id) on delete set null,
  converted_customer_id text references public.campora_customers(id) on delete set null,
  lost_reason text,
  notes text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'nfc_orders_lead_id_fkey'
      and conrelid = 'public.nfc_orders'::regclass
  ) then
    alter table public.nfc_orders
      add constraint nfc_orders_lead_id_fkey
      foreign key (lead_id) references public.business_leads(id) on delete set null;
  end if;
end
$;

create table if not exists public.lead_activities (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.business_leads(id) on delete cascade,
  activity_type text not null
    check (activity_type in ('call','whatsapp','email','meeting','demo','note','status_change','follow_up')),
  subject text,
  details text,
  outcome text,
  next_follow_up_at timestamptz,
  performed_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.nfc_suppliers (
  id uuid primary key default gen_random_uuid(),
  supplier_name text not null,
  contact_person text,
  email text,
  phone text,
  whatsapp text,
  address text,
  product_categories text[] not null default '{}'::text[],
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nfc_supplier_orders (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.nfc_suppliers(id) on delete restrict,
  nfc_order_id uuid references public.nfc_orders(id) on delete set null,
  purchase_order_number text not null unique,
  status text not null default 'draft'
    check (status in ('draft','placed','confirmed','in_production','shipped','received','cancelled')),
  ordered_items jsonb not null default '[]'::jsonb,
  quantity integer not null default 1 check (quantity > 0),
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
  shipping_cost numeric(12,2) not null default 0 check (shipping_cost >= 0),
  other_cost numeric(12,2) not null default 0 check (other_cost >= 0),
  total_cost numeric(12,2) not null default 0 check (total_cost >= 0),
  currency text not null default 'INR' check (currency = 'INR'),
  expected_delivery_at timestamptz,
  received_at timestamptz,
  supplier_reference text,
  notes text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nfc_expenses (
  id uuid primary key default gen_random_uuid(),
  nfc_order_id uuid references public.nfc_orders(id) on delete set null,
  supplier_order_id uuid references public.nfc_supplier_orders(id) on delete set null,
  expense_category text not null
    check (expense_category in ('materials','manufacturing','shipping','packaging','marketing','refund','miscellaneous')),
  description text not null,
  amount numeric(12,2) not null check (amount >= 0),
  currency text not null default 'INR' check (currency = 'INR'),
  incurred_at date not null default current_date,
  reference_number text,
  notes text,
  recorded_by text,
  created_at timestamptz not null default now()
);

create index if not exists business_leads_status_followup_idx
  on public.business_leads (status, next_follow_up_at);
create index if not exists business_leads_assigned_status_idx
  on public.business_leads (assigned_to, status, updated_at desc);
create index if not exists business_leads_business_name_idx
  on public.business_leads (lower(business_name));
create index if not exists lead_activities_lead_created_idx
  on public.lead_activities (lead_id, created_at desc);
create index if not exists nfc_supplier_orders_supplier_status_idx
  on public.nfc_supplier_orders (supplier_id, status, created_at desc);
create index if not exists nfc_expenses_incurred_idx
  on public.nfc_expenses (incurred_at desc);
create index if not exists nfc_expenses_order_idx
  on public.nfc_expenses (nfc_order_id);

alter table public.business_leads enable row level security;
alter table public.lead_activities enable row level security;
alter table public.nfc_suppliers enable row level security;
alter table public.nfc_supplier_orders enable row level security;
alter table public.nfc_expenses enable row level security;

-- CRM, supplier and internal financial data are not exposed to customers.
-- Only trusted backend code using service_role may access these tables.
revoke all on public.business_leads, public.lead_activities, public.nfc_suppliers,
  public.nfc_supplier_orders, public.nfc_expenses from anon, authenticated;
grant all on public.business_leads, public.lead_activities, public.nfc_suppliers,
  public.nfc_supplier_orders, public.nfc_expenses to service_role;
