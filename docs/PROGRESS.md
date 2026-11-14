# Progress

_Last updated: 2026-11-15 · Keep this file under ~80 lines. Finished detail lives in git history._

## Current focus
**M7: Expenses + Financials** (§2.9, §3.6). **Plan mode first** (CLAUDE.md). M6 is done: shipments on the order page and `/shipments` (§3.5), payments/refunds with balance and refund due, dashboard payment/AWB/partner additions, `/code-review` findings fixed.

## Next steps
1. **Plan M7 in plan mode.** Read §2.9 and §3.6; the `expenses` table exists in `src/db/schema.ts`.
2. **Step 1 (agreed): order totals in SQL**, matching `features/orders/pricing.ts` (incl. percent-discount rounding; tests comparing the two on many cases). Use it to filter the dashboard by payment in the query (remove `PAYMENT_FILTER_SCAN_LIMIT` in `features/orders/queries.ts`) and for §3.6 sums. Must land before M8.
3. **Expenses** (`features/expenses/`): add/edit/delete, list by month and category; money via `moneyField`.
4. **Financials page** for a period (this month, last month, custom): revenue on delivered date at order total, COGS, courier cost (RTO courier cost still an expense), discounts, shipping charged vs paid, pipeline, expenses by category, net profit, cash received vs outstanding receivables (`features/payments/balance.ts`). Pure calculations unit-tested.
5. Charts (Recharts): monthly revenue/profit trend, top products by quantity and profit. Link from More.

## Milestones (MVP)
- [x] **M0** Project setup: scaffold, Docker, DB, auth, layout, lib helpers
- [x] **M1** Data model + Settings: full schema, managed lists, categories + production stages, customisation options, seed data (§2, §3.7)
- [x] **M2** Customers: list, search, detail, addresses, duplicate warnings (§2.1, §3.3)
- [x] **M3** Products: grid, CRUD, photos, archive, duplicate (§2.2, §3.4)
- [x] **M4** Orders: create/detail, items, customisations, pricing, per-item stages, status history (§2.4–2.6, §3.2)
- [x] **M5** Order dashboard: cards, filters, group-by, search, Kanban, quick actions (§3.1)
- [x] **M6** Shipments + Payments (§2.7, §2.8, §3.5)
- [ ] **M7** Expenses + Financials (§2.9, §3.6)
- [ ] **M8** Spreadsheet import (§3.8)
- [ ] **M9** Polish: mobile pass, validation, audit fields, production Dockerfile, backup script

## Decisions not in the spec
- Production hosting is deliberately **undecided**. Keep everything portable (see CLAUDE.md hard rules).
- During development, real business data stays in the spreadsheet. The local DB is disposable.
- Local S3 is **SeaweedFS** (`weed mini`), not MinIO: MinIO stopped publishing Docker images. The S3 client is `aws4fetch` (AWS SDKs are lint-banned).
- Integration tests (`*.int.test.ts`) may import the DB directly to seed and assert; the DB-import lint rule exempts them.
- Next 16 `cacheComponents` and `partialPrefetching` are on: route `params`, session reads and `usePathname()` must sit inside `<Suspense>`; no `generateStaticParams` on session pages.
- Quality controls approved 2026-11-13 (see CLAUDE.md). **Declined**: Playwright E2E tests, lint-on-edit hook, git pre-commit hook, GitHub Actions CI. Don't add these unless the user asks.
- **Sign-in brute force**: per-IP limit (Better Auth, 3/10s) plus a per-username cap (10 per 15 min, `src/db/sign-in-attempts.ts`), which also counts wrong current passwords in "Change password". An admin password reset lifts the lockout. Accepted trade-off: a known username can be locked out for up to 15 min.
- **Production must sit behind a reverse proxy**. `next start` refuses `x-forwarded-for` with empty `TRUSTED_PROXIES`, and refuses the example `BETTER_AUTH_SECRET`. To run `next start` locally, set `TRUSTED_PROXIES=::1`.
- **Users**: public sign-up is off; users are managed in Settings. Deactivation (not deletion) ends sessions and blocks sign-in; you can't deactivate yourself or the last active user, and you can't reset your own password (use "Change password").
- **Ordered lists** (list items, partners, categories, options, stages) serialise adds and moves with `pg_advisory_xact_lock` (`src/db/locks.ts`): `FOR UPDATE` locks nothing on an empty list.
- **Order delivered date**: DB CHECK `(status = 'delivered') = (delivered_date IS NOT NULL)`. The M4 status-change function must set it on delivery and clear it when an order moves back.
- Sizes are stored in whole mm and grams; percentages as basis points. The spec shows sizes in cm, so forms take cm and convert.
- **Customers**: the list is newest first (not by name). Country is always India (PINs are Indian; state is a dropdown of states/UTs). A customer keeps at least one address with exactly one default; deleting the default promotes the oldest other. Address changes lock the customer row (`FOR NO KEY UPDATE`). Mobile and Instagram handle are normalised (+91/0 stripped; @, case and profile links stripped; post links refused).
- Customers without a source (imports) show "Not recorded" and stay unset when edited; adding requires one.
- **Products**: product IDs stored in capitals, unique ignoring case. The list defaults to active products. Duplicate = Add form prefilled from `?from=` (no ID, no photos). Delete only if never ordered (FK); otherwise archive. Options Settings stops offering for a category may stay on existing products until unticked.
- **Photos**: shrunk in the browser to 1600 px JPEG (≤1.5 MB, quality lowered to fit; metadata dropped); server accepts JPEG/PNG/WebP by magic bytes; up to 5 per product. Served through `/api/photos/[id]` (session-checked, streamed, private cache, nosniff, sandbox CSP) instead of signed URLs, so S3 needn't be reachable from browsers. `serverActions.bodySizeLimit` is 2 MB and applies to every action.
- **Orders**: Ready for pickup is one tap (only once every item is at its last stage; never automatic). Delivered needs every item finished but no shipment (hand-over); delivered date between the order date and today. Docket raised needs a shipment, In transit/Returned an AWB. Any other change is allowed (corrections), always via `src/db/order-status.ts`. Leaving Cancelled clears the cancel details.
- **Order edits** keep existing items' unit cost, category, stage and unchanged customisation snapshots (even if Settings retired the option); new items/customisations take today's prices; items can be added only In production / On hold. Duplicate uses today's prices. Order code never changes.
- **Customer totals**: order count excludes cancelled; lifetime spend = delivered orders' totals (§3.6 revenue).
- **Dashboard**: lives at `/orders`; `/` redirects there and there's no Home tab. Card "Advance" moves one-category orders to the next stage, then Ready for pickup, then the next fulfilment status only when its rule is met; mixed-category orders advance on the order page. Search with untouched status chips looks at every status. Open orders sort first (promised soonest), then closed ones most recent first; limit 200. Kanban drops on Delivered/Cancelled open the status form; refusals show on the card. Filter dropdowns list only values some order uses.
- **Shipments**: an order's latest shipment is its current one; it follows the order's shipping statuses (delivered date on delivery; no AWB → stays Docket raised); moving the order back to a non-shipping status returns it to Docket raised. In transit needs the latest shipment's AWB. AWBs stored without spaces in capitals. Only dockets that never went out, and that the order's status doesn't depend on, can be deleted. Inactive partners/aggregators stay on shipments already using them.
- **Payments**: typed positive, refunds stored negative; net paid can never go below 0. A cancelled order owes nothing (money kept = refund due); overpaid = refund due. "Refund owed" on a cancelled order clears when refunds bring net paid to 0. Payment dates can't be in the future.
- **Errors**: `UserFacingError` (`lib/errors`) messages are shown by `authedAction`; `ActionError` and `OrderRuleError` extend it.
- Phone testing on the LAN: add the dev server's Network URL to `TRUSTED_ORIGINS` in `.env`.
- GitHub: private repo `lakshaymathur/handmadesbyus-dashboard`. A repo-local git credential helper pushes as `lakshaymathur` whichever `gh` account is active.

## Known issues / TODO
- Dashboard payment filter scans at most 1,000 orders (`PAYMENT_FILTER_SCAN_LIMIT`) until M7 step 1 moves totals into SQL.
- M8 import must advance `id_counters` past imported customer numbers and order codes.
- Dashboard filter choices (customers, products, categories, colours) are queried on every dashboard render; revisit if customer count gets large after M8 import.
- Consider a lint rule that every exported function in `features/*/queries.ts` calls `requireUser()`.
- `npm audit`: 7 moderate issues in `@typescript-eslint` (used only for linting, not shipped in the app). Recheck after dependency updates.
- When the startup env check fails, Next.js keeps running and returns 500s instead of exiting. Make it exit in the M9 Dockerfile (wrap `server.js`).
- Production migration strategy (when and how `db:migrate` runs on deploy) is undecided (M9).
- No security headers yet (CSP, `frame-ancestors`). Low risk because cookies are `SameSite=Lax`; add them in M9.
