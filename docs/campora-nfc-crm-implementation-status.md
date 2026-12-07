# CAMPORA NFC Products + CRM — implementation status

Branch: `feature/campora-nfc-crm-expansion`

Status: **feature implementation complete; staging validation and production rollout remain pending.** This branch is not merged or deployed, and no production schema has been changed.

## Implemented in this branch

### Customer-facing NFC storefront
- New NFC Products navigation and responsive storefront route.
- Active product catalogue with product images, descriptions, base price and minimum quantity.
- Multi-product direct checkout with totals recalculated from the database on the server.
- Custom quotation request path, including product selections or free-form requirements.
- Authenticated customer order history for NFC orders.
- Customer quote accept/decline flow.
- Manual UPI payment flow using the existing CAMPORA UPI ID/QR component.
- UTR and payment screenshot submission. Screenshot is validated as PNG/JPEG and stored in the existing private `campora-private` bucket.

### Admin NFC operations
- Separate NFC Products & CRM tab in the existing admin dashboard.
- Product creation, image URL, price editing, publish/hide and archive actions.
- NFC order queue and status controls.
- Separate payment confirmation/rejection actions; fulfilment statuses are blocked until payment is verified.
- Secure, short-lived signed payment-proof links for administrators.
- Quotation revision creation and customer response workflow.
- Admin-only business leads pipeline, status changes, follow-up dates, notes/interactions, CSV import/export and lead-to-order conversion.
- Supplier directory and supplier purchase orders with status tracking.
- NFC expense recording and revenue/cost summary.

### Backend and database draft
- Separate Express router mounted behind existing CAMPORA auth middleware.
- Customer endpoints enforce customer role and filter by the signed session ID.
- All CRM, supplier, expense and finance endpoints enforce the separate administrator session.
- Server-side product price calculation; browser-submitted prices are not trusted.
- Dedicated relational tables for products, orders, items, quote revisions, order events, leads, lead activities, suppliers, supplier purchase orders and expenses.
- RLS enabled; direct anon/authenticated table access revoked; service-role access is server-side only.

## Current API route groups
- Public: `GET /api/nfc/products`
- Customer: `/api/customer/nfc/orders` and order payment / quotation response routes
- Admin: `/api/admin/nfc/products`, `orders`, `leads`, `suppliers`, `supplier-orders`, `expenses`, `finance`

## Important operational safeguards
1. No NFC products are seeded or automatically published. Admin must confirm real product descriptions, pricing, minimum quantities, stock status and image URLs.
2. The current CAMPORA customer identity source is the signed application session backed by the `users` JSONB array in `campora_app_state`. NFC order ownership uses that session ID and intentionally does not assume every new user is mirrored into `campora_customers`.
3. UPI payments remain manual. Admin must verify the actual bank transaction before marking an NFC order paid.
4. Supplier purchase-order totals are shown separately from recorded expenses. Estimated profit is paid NFC revenue minus recorded NFC expenses; supplier costs are reported separately to avoid double-counting when a supplier invoice is also entered as an expense.
5. The draft migrations have not been applied. Production migration reconciliation is documented separately; nine historical production migrations are absent from the repository's migration folder. Do not replay or backfill them as part of this feature.
6. Before production, take a Supabase backup, review/apply the two additive migrations through a controlled migration process, and verify RLS/grants again.

## Verification
- GitHub Actions CI is configured for this feature branch.
- CI runs dependency audit, TypeScript type-check, NFC backend tests, and frontend/backend build.
- The NFC tests cover UTR validation, line-total rounding, and route registration/access-boundary middleware counts.
- The latest verified CI run is `47839521566` on commit `2ce4ff7729bfdf8db54aca72976ff42015396bfa`; dependency audit, TypeScript type-check, NFC backend tests and frontend/backend build all passed.
- The latest UI maintenance change corrected CRM CSV import/export newline handling and whitespace-based header normalization. CI confirms it compiles and builds; browser-level CSV import/export testing is still outstanding.
- A successful CI run verifies compilation and the current unit/registration checks. It does not replace browser-based end-to-end testing against an isolated staging database.

## Still required before this is considered production-ready
- Review CI for the latest hardening commit before proceeding.
- A read-only check of the production migration history found nine applied migrations; the feature branch's draft migrations are not applied. The production project's security checks returned no warning-or-higher findings at the time of review. No development branches currently exist.
- The Supabase development-branch quote is USD 0.01344/hour. It was not created because the project must remain at ₹0; do not create paid staging resources without fresh explicit approval.
- Vercel preview environment configuration is not safely isolated from production Supabase configuration. Do not use preview for checkout, payment, or data-mutating tests until a zero-cost isolated backend is available and verified.
- Run browser end-to-end tests with a non-production Supabase project and test customer/admin accounts.
- Test the complete payment-proof workflow and signed URL access.
- Test customer ownership isolation and admin-only CRM/supplier/finance access.
- Confirm all product pricing, stock, image assets, shipping terms and quote validity rules.
- Confirm the private storage bucket accepts the NFC payment proof paths.
- Review database migration SQL and backup/rollback plan with production schema snapshot.
- Pull request #24 is already open as a draft: https://github.com/Coode-Tanmay/campora-website/pull/24.
- Do not merge or deploy until the above checks are complete. Production schema and live data remain unchanged.
