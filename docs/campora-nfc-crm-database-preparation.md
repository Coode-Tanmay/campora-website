# CAMPORA NFC + CRM database preparation

Status: **draft only — not applied to Supabase**.

## Files
- `20261207000100_nfc_catalogue_orders_quotes.sql`: catalogue, customer orders, order items, quotation revisions and order event history.
- `20261207000200_nfc_crm_suppliers_finance.sql`: business leads, lead activity, suppliers, supplier purchase orders and expenses.

## Production facts checked before drafting
- Active project: `campora-production` (`zwlvbmwnonhaxbavhsvn`), PostgreSQL 17.
- Existing customer identity table: `public.campora_customers`; its primary key is `text`, not UUID.
- Existing order/customer records use the `campora_*` relational model as well as the legacy JSONB app-state store.
- The production database reports nine applied migrations, including checkout, wallet and referral migrations. The GitHub repository's checked-in migration folder did not contain the complete production migration history at the time of this draft. This must be reconciled before these files are treated as deployable migrations.

## Security model
- Every new table has RLS enabled.
- Direct `anon` and `authenticated` table access is revoked; `service_role` is granted backend access.
- Public product catalogue, customer order access and all admin-only CRM operations must go through the CAMPORA Express API. API handlers must enforce customer ownership, and every CRM/supplier/expense route must use the existing `requireAdmin` middleware.
- Never expose the Supabase service-role key in frontend code.

## Important implementation notes
1. These are additive table definitions. No existing digital-service tables are altered.
2. The lead-to-order foreign key is intentionally added from the CRM migration to the NFC order table created by the first migration.
3. Customer IDs use `text` and reference `campora_customers(id)`, matching the live schema.
4. Product rows default to inactive until an admin has reviewed pricing, product copy, stock state and customisation fields.
5. Quote revisions are immutable snapshots in the application layer; do not overwrite previously sent quote revisions.
6. Calculate payable totals server-side. Never trust browser-supplied prices, discounts, payment status or supplier costs.
7. Add file upload validation and private storage policies separately before enabling customer logo uploads.
8. The SQL uses conventional timestamped migration names for review in this branch. Before application, validate the local Supabase CLI migration workflow and compare against the full production migration history; do not blindly replay migrations or apply this draft to production.

## Rollback outline
- Before application: delete these draft files; no database change has occurred.
- After application but before any NFC data exists: a reviewed down-migration may drop the new NFC/CRM tables in dependency order.
- After data exists: do not drop tables as a rollback. Disable new UI/API routes, preserve records, and deploy a forward corrective migration. Take a database backup before any schema application.
