# CAMPORA NFC + CRM database preparation

Status: **draft only — not applied to Supabase**.

## Files
- `20261207000100_nfc_catalogue_orders_quotes.sql`: catalogue, customer orders, order items, quotation revisions and order event history.
- `20261207000200_nfc_crm_suppliers_finance.sql`: business leads, lead activity, suppliers, supplier purchase orders and expenses.

## Staging application (2026-12-07)
- The existing `Coode-Tanmay's Project` Supabase project (`kuydwyqznvegrfgbtwzf`) was confirmed active and empty under the CAMPORA Free organization.
- Both NFC migrations were applied successfully to this staging project, in order. A minimal `campora_app_state` bootstrap migration was also applied so the Express backend can initialize without copying production customer/order data. The bootstrap table matches the production four-column schema and service-role-only access model.
- All 10 new tables were verified with RLS enabled. The `anon` and `authenticated` roles have no direct SELECT privileges; `service_role` has SELECT privileges.
- Staging `campora-private` bucket has now been created and verified: private, 5 MB limit, and 12 MIME types matching production. Production bucket was inspected read-only and remains unchanged.
- Staging advisor results currently show no warning-or-higher issues. Backend tables use RLS and service-role-only access. Browser end-to-end testing still requires a separate staging API service.

## Production facts checked before drafting
- Active project: `campora-production` (`zwlvbmwnonhaxbavhsvn`), PostgreSQL 17.
- Existing customer identity table: `public.campora_customers`; its primary key is `text`, not UUID.
- Existing order/customer records use the `campora_*` relational model as well as the legacy JSONB app-state store.
- The production database reports these nine applied migration records:
  - `20261119203016 campora_private_storage`
  - `20261119204029 campora_private_storage_zip_mime`
  - `20261119204204 campora_relational_records`
  - `20261120023504 campora_security_performance_hardening`
  - `20261120032859 allow_text_reference_uploads`
  - `20261124081215 campora_cart_checkout_wallet_referrals`
  - `20261124081455 campora_referral_code_atomic_use`
  - `20261124090730 campora_referral_admin_audit_and_usage_corrections`
  - `20261124091226 campora_referral_lookup_index`
- Only two checked-in repository migrations match production migration records by SQL purpose/content: security/performance hardening and text-reference uploads. Seven production migration records have no corresponding checked-in migration file.
- Conversely, `202611190001_campora_persistent_state.sql` exists in GitHub and its table is present in production, but no matching version appears in the production migration ledger. It was likely applied outside the tracked migration history; that is an inference, not confirmed provenance.
- The live schema confirms all expected `campora_*` tables, including cart, checkout batch, wallet, wallet ledger and referral records. The production migration ledger's `statements` arrays contain the SQL for all nine recorded migrations; this was inspected read-only to verify the deployed schema's provenance.
- Conclusion: do not try to backfill the seven missing historical files into the active migration folder and do not replay them. Doing so risks duplicate or conflicting DDL. Keep this NFC work additive and treat production's migration ledger as authoritative until a separately reviewed baseline/reconciliation process is approved.

## Read-only security checks
- Supabase security issue scan returned no warning-or-higher findings at the time of review. This is a point-in-time result, not a guarantee of security.
- All current `campora_*` tables have RLS enabled. The read-only grant check showed `service_role` access and no direct `anon`/`authenticated` table grants for these tables.
- Existing wallet/referral RPCs are `SECURITY INVOKER`; their execute privileges are limited to `service_role`. Do not broaden these grants.
- Legacy Supabase-auth tables (`profiles`, `orders`, `payment_submissions`, `order_files`) have customer ownership policies. The CAMPORA Express API uses a separate application session model, so new tables should remain behind that API rather than assuming `auth.uid()` matches CAMPORA customer IDs.

## Security model
- Every new table has RLS enabled.
- Direct `anon` and `authenticated` table access is revoked; `service_role` is granted backend access.
- Public product catalogue, customer order access and all admin-only CRM operations must go through the CAMPORA Express API. API handlers must enforce customer ownership, and every CRM/supplier/expense route must use the existing `requireAdmin` middleware.
- Never expose the Supabase service-role key in frontend code.

## Important implementation notes
1. These are additive table definitions. No existing digital-service tables are altered.
2. The lead-to-order foreign key is intentionally added from the CRM migration to the NFC order table created by the first migration.
3. Customer IDs use `text` and intentionally do not have a foreign key to `campora_customers`: the current application session identity source is the `users` JSONB array in `campora_app_state`, and newly registered users are not consistently mirrored into `campora_customers`. The API enforces ownership using the signed CAMPORA session ID.
4. Product rows default to inactive until an admin has reviewed pricing, product copy, stock state and customisation fields.
5. Quote revisions are immutable snapshots in the application layer; do not overwrite previously sent quote revisions.
6. Calculate payable totals server-side. Never trust browser-supplied prices, discounts, payment status or supplier costs.
7. Add file upload validation and private storage policies separately before enabling customer logo uploads.
8. The SQL uses conventional timestamped migration names for review in this branch. Before application, validate the local Supabase CLI migration workflow and compare against the full production migration history; do not blindly replay migrations or apply this draft to production.

## Rollback outline
- Before application: delete these draft files; no database change has occurred.
- After application but before any NFC data exists: a reviewed down-migration may drop the new NFC/CRM tables in dependency order.
- After data exists: do not drop tables as a rollback. Disable new UI/API routes, preserve records, and deploy a forward corrective migration. Take a database backup before any schema application.
