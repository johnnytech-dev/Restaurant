# Studio Cafe

Restaurant ordering system: diners order at the table, for pickup or for delivery; the kitchen, riders and admins each get their own screens.

This is an npm workspaces monorepo:

| Workspace | Path | Stack |
| --- | --- | --- |
| `@studio-cafe/web` | `apps/web` | React 18, Vite, TypeScript, Tailwind CSS, React Router, Framer Motion |
| `@studio-cafe/api` | `apps/api` | Node.js, Express 5, TypeScript, Prisma, PostgreSQL |
| `@studio-cafe/shared` | `packages/shared` | Types, constants, pricing, and the menu catalog, used by both apps |

**Status:** the full diner flow and the kitchen are built, with their API endpoints:
- Diner screens: Login, OTP verification, Menu, Item detail, Bag, Checkout, Payment, Orders, Order tracking and Receipt.
- Staff screen: the Kitchen display (`/kitchen`).

The rider and admin screens are placeholders, each with a role guard and a list of planned features. The admin Dashboard links to the kitchen.

## Money: one source of truth

- Every amount is an **integer in the currency's minor units**, in the database, the API and the web app. For UGX (0 decimals) 1 unit = UGX 1, so `28000` is `UGX 28,000`. It becomes text only at display time (`formatMoney` in `packages/shared/src/money.ts`, `formatCents` on the web), using the currency and locale from `restaurant_settings`.
- **Naming:** fields and columns keep their historical "cents" names (`price_cents`, `totalCents`, `formatCents`) to avoid a breaking rename. Read "cents" as "minor units" everywhere.
- All totals come from `calculateTotals(items, fulfillmentType)` in `packages/shared/src/pricing.ts`, used by both the API and the web app:
  - Tax (VAT, 18% placeholder) is rounded half up to the smallest unit, with integer math only. With `prices_include_tax = false` it is added on top: `total = subtotal + tax + fee`. With `prices_include_tax = true` the menu prices already contain it: `tax = subtotal × rate / (1 + rate)` is shown as "VAT included" and `total = subtotal + fee`.
  - The fee is a flat service fee for dine-in and pickup (UGX 3,000), or the delivery fee for delivery (UGX 5,000), set in `restaurant_settings`.
  - Each order saves `tax_included`; the `ck_orders_total_math` check enforces the matching formula.
- The Menu's cart bar shows the **Subtotal** only. Tax and fees appear from the Bag onward. Item counts are the sum of quantities everywhere.
- The API always prices from the database. Any price a client sends is ignored.
- When an order is placed, the server re-prices the bag and saves the totals and an **immutable copy of every line** on the Order. Payment, Tracking and Receipt read only those saved values, so a later menu edit never changes an old receipt.

## Uganda: currency, VAT, phones and mobile money

Migration `apps/api/prisma/migrations/7_uganda_currency/migration.sql` (apply with `npm run db:migrate`):

- Once only (guarded): converts every stored amount from the old 100-per-shilling scale to 1 = UGX 1 (menu prices, option deltas, fees, order and payment amounts; the `order_items` read-only trigger is paused just for this).
- Adds `restaurant_settings` columns: `currency_code` ('UGX'), `currency_symbol` ('UGX'), `currency_decimals` (0), `prices_include_tax` (false), `tax_label` ('VAT'), `default_phone_country_code` ('+256'), `locale` ('en-UG'), `enabled_mobile_providers` (MTN, AIRTEL). `GET /api/restaurant` exposes them and the web `CurrencyProvider` (`apps/web/src/lib/currency.tsx`) uses them for every amount.
- Adds `orders.tax_included` and updates `ck_orders_total_math`.
- Sets the placeholder prices, 18% VAT and the UGX 3,000 service / 5,000 delivery fees. **Confirm the tax rate and whether prices include tax with your accountant** (Admin > Restaurant Settings > Pricing).

Formatting: amounts read `UGX 28,000` on screens, emails, SMS, receipts, tickets, the admin and charts. CSV exports keep raw numbers plus a `Currency` column. Times use Africa/Kampala and the locale's clock (24-hour for en-UG, never "13:42 PM").

Phones: the default country is Uganda (+256, placeholder `+256 7XX XXX XXX`). `07XX XXX XXX` and `7XX XXX XXX` become `+2567XXXXXXXX` (`normalizePhone` in `packages/shared/src/phone.ts`). Ugandan numbers must be mobile: MTN 076/077/078, Airtel 070/074/075. Other countries need a valid E.164 number.

Mobile money: MTN Mobile Money and Airtel Money by default; M-Pesa appears only when added to `enabled_mobile_providers` (Admin > Restaurant Settings > Money and phones). A Ugandan number must belong to the chosen network.

## Order lifecycle

```
PENDING_PAYMENT -> CONFIRMED | CANCELLED
CONFIRMED       -> PREPARING | CANCELLED
PREPARING       -> READY            ("Ready for table service" / "Ready for pickup" / "Out for delivery")
READY           -> COMPLETED        ("Served" / "Picked up" / "Delivered")
```

- The state machine lives in `packages/shared/src/orderStateMachine.ts`. The API enforces it, and every change is recorded in `OrderStatusEvent` (who and when).
- An order reaches the kitchen only once it is **CONFIRMED**: after a card or mobile money payment succeeds, or when the diner confirms Pay at counter. Unpaid orders never show on `/kitchen`.
- Order numbers are sequential, `SC-8001`, `SC-8002`, …, shown as `#SC-8001`.
- All dates are shown in the restaurant's time zone as `Nov 24, 2026 · 1:42 PM`.

## Requirements

- Node.js 20 or newer (npm 10+)
- A PostgreSQL database (the project uses Neon, Postgres 18) with the Studio Cafe schema. Only needed for the API and database scripts.

## Setup

```bash
# 1. Install everything (this also builds packages/shared and runs prisma generate)
npm install

# 2. Create your environment file in the repo root
cp .env.example .env
#    then set DATABASE_URL, DIRECT_URL, JWT_SECRET and SEED_STAFF_PASSWORD

# 3. Check the database
npm run db:status    # migration state
npm run db:verify    # connection, tables, enums, triggers, and a full order flow (rolled back)

# 4. Set the staff passwords (only replaces the REPLACE_WITH_BCRYPT_HASH placeholders)
npm run db:seed
```

### The database schema

The schema in `apps/api/prisma/migrations/0_init/migration.sql` is the source of truth: 15 tables, the enums, check constraints, partial unique indexes, the `order_public_id_seq` order numbers (`SC-8001`, ...), the generated `order_items.line_total_cents`, and the triggers that guard order status changes, stamp their timestamps, log `order_status_events` and keep `order_items` read-only. `schema.prisma` maps onto it without changing it.

On a database that already has the schema (like the Neon one), the migration is only *recorded* as applied: `npm run db:baseline` (already done). On an empty database, `npm run db:migrate` (`prisma migrate deploy`) creates it.

**Never run `prisma migrate dev`, `prisma migrate reset` or `prisma db push` against Neon.** They can drop data or try to recreate what the triggers manage. For a schema change, write a new SQL migration folder by hand, check it with `npx prisma migrate diff`, and apply it with `npm run db:migrate`.

On npm 11+, `npm install` may warn that Prisma and esbuild install scripts were not run. Both apps still build. If Prisma later reports missing engines, run `npm install-scripts approve prisma @prisma/client @prisma/engines` and install again.

## Scripts

Run these from the repo root.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the API and the web app together |
| `npm run dev:web` | Starts the web app at http://localhost:5173 |
| `npm run dev:api` | Starts the API at http://localhost:4000, restarting on changes |
| `npm run build` | Builds shared, then web, then API |
| `npm run typecheck` | Type-checks every workspace |
| `npm test` | Runs the shared, API and web unit tests |
| `npm run test:e2e` | Runs the Playwright end-to-end test (customer + kitchen) |
| `npm run db:migrate` | Runs `prisma migrate deploy` (applies new migration folders only) |
| `npm run db:status` | Shows which migrations are applied |
| `npm run db:verify` | Checks the live database and runs the services against it inside a transaction that is rolled back |
| `npm run db:baseline` | Marks `0_init` as applied on a database that already has the schema |
| `npm run db:seed` | Ensures the settings row and sets staff passwords. Never duplicates or adds menu rows. |
| `npm run db:studio` | Opens Prisma Studio to browse data |

In development the web app proxies `/api/*` and `/socket.io` to the API on port 4000, so you don't need to set `VITE_API_URL`.

## Mock mode (no database needed)

By default, the web app runs everything against in-browser mocks that follow the same rules and return the same error codes as the API. That covers sign-in, the menu, the bag, orders, payments and the kitchen.

- The mock menu is `CATALOG` (`packages/shared/src/catalog.ts`), which mirrors the seed rows in the SQL schema.
- Mock orders live in `localStorage`. Open `/kitchen` in one tab and the diner screens in another, in the same browser, to watch orders move.
- Live updates go through an in-browser event bus between tabs, so the kitchen sees a paid order immediately.
- **Demo lifecycle:** paid orders move on by themselves (Preparing after 8s, Ready after 20s, Completed after 30s). Any kitchen action on an order stops this for that order. Turn it off with `VITE_MOCK_AUTO_ADVANCE=false`.
- The mock follows opening hours (11:00–22:00 local time). To place orders at any time, add `VITE_MOCK_ALWAYS_OPEN=true` to `.env`.

To use the real API instead, see [Using the real API](#using-the-real-api).

## Trying checkout, payment and the kitchen

1. **Checkout** (`/checkout`, step 1 of 2). It needs a non-empty bag, and either a signed-in account or a guest with a table (`?table=04`).
   - Choose Dine-in, Pickup or Delivery. The default is Dine-in when a table is known, otherwise Pickup.
   - Dine-in tables are checked against `restaurant_settings.table_count`. Pickup shows the address and a ready time. Delivery takes an address, offers saved addresses and "Save this address", and is switched off when `delivery_enabled` is off or the restaurant is closed.
   - Guests can only order dine-in.
2. **Payment** (`/payment/:orderId`, step 2 of 2). Test details, the same for the web mock and the API's mock gateway:

   | Method | Result |
   | --- | --- |
   | Card `4242 4242 4242 4242`, a future expiry, any 3-digit CVC, any name | Paid (about 1.2s) |
   | Card `5555 5555 5555 4444` | Paid (Mastercard) |
   | Card `4000 0000 0000 0002` | Declined (it tokenizes to `tok_fail`) |
   | Mobile money, any number | "Approve the payment on your phone", then approved after 5 seconds |
   | Mobile money, number `0000000000` | Declined |
   | Pay at counter (dine-in and pickup only) | Order placed now, paid at the counter |

   Card numbers never reach the API: the card form hands them to the gateway's tokenizer, and only the token is sent. A request that contains a card number or CVC is rejected. Unpaid orders are cancelled once `orders.payment_expires_at` passes (`restaurant_settings.payment_timeout_minutes`, 15 by default).
3. **Tracking** (`/orders/:orderId`). It shows:
   - a Live pill (Reconnecting… when the socket drops, with a 5s refresh as fallback);
   - the estimated ready time;
   - the 4 steps, with real times from the status history;
   - Call for staff (dine-in);
   - Cancel, until the kitchen starts. A paid order is refunded.

   When the order is ready you get a toast and a vibration. When it's completed, you get a success block and "Rate your order".
4. **Receipt** (`/orders/:orderId/receipt`). Built only from the saved order and payment, for example "Visa ending in 4242". You can rate with 1–5 stars once the order is completed. **Download PDF** uses the browser's print dialog.
5. **Kitchen** (`/kitchen`, KITCHEN or ADMIN; anyone else gets a 403 page). Laid out for a landscape tablet.
   - **Header:** a live 24-hour clock, the connection indicator, audio alerts for new orders, and the sold-out manager.
   - **Columns:** 1. New orders, 2. Preparing, 3. Ready.
   - **Tickets:** a timer that turns from light orange to orange (8 min) to deep orange (15 min), plus NEW and PAY AT COUNTER tags and highlighted notes.
   - **Actions:** Accept order, Mark ready, Complete (Handed to rider for delivery), and Recall.
   - **Footer:** live status, the average ticket time today, and what's sold out.
   - **Signing in:** kitchen staff land on `/kitchen` after signing in. In mock mode, any email starting `kitchen@` works. With the real API, use `kitchen@studiocafe.test` and `SEED_STAFF_PASSWORD`.

## Trying sign-in

Phone sign-in uses the mock in `src/features/auth/services/authService.mock.ts`. Every mock sign-in call waits 600ms.

- `http://localhost:5173/login?table=04` shows **Order as guest (Table 04)**. Without `?table` it shows **Order as guest**. The table number is kept through sign-in to `/menu?table=04`.
- **Phone**: any valid number continues to `/verify-otp`. A number ending in `0000` shows the error alert.
- **Verify code**: the mock code is always **`123456`** (it's also logged in the browser console). Any other code shows how many tries are left; after 5 wrong tries the code is locked until you request a new one. **Change number** and the back arrow return to `/login` with the number filled in.
- **Email** (mock): any email and password signs in. An email starting with `fail@` shows the error alert. Emails starting with `kitchen@`, `rider@` or `admin@` sign in with that role, so you can test the role guards on `/kitchen`, `/rider` and `/admin`. With the real API, email sign-in uses `POST /auth/login`.

After signing in, any guest bag is merged into the account's bag (`POST /cart/merge`). You then continue to the page that asked you to sign in, or to `/menu`.

## Trying the menu and bag

- **Menu** (`/menu?table=04`): category chips with counts (Starters 4, Mains 4, Drinks 3, Dessert 2), and the open/closed status. The Dry-Aged Ribeye is **sold out** and can't be added. The round button quick-adds a dish. Dishes with choices (Smoked Wagyu Burger, Cold Brew Tonic) open their detail page instead.
- **Item detail**: pick a portion (e.g. Double Patty (350g) +UGX 6,000), add a note (max 200 characters) and a quantity. The button shows the line price.
- **Bag** (`/cart`): change quantities (at 1, the minus button becomes a remove button), choose Dine-in, Pickup or Delivery, and see the subtotal, 8% tax, fee and total. The same dish with a different option or note is a separate line. Adding the exact same thing again just raises the quantity.
- The bag is kept in `localStorage`, so it survives a refresh. The **Bag** badge in the bottom bar is the sum of quantities and bounces when it goes up.

## Using the real API

1. Set `DATABASE_URL` (and `DIRECT_URL`) in `.env` and check it with `npm run db:verify`.
2. Add `VITE_USE_MOCK_API=false` to `.env` and restart `npm run dev`.
3. Sign in with a phone number. In development the code is printed in the API console as `[sms] from=StudioCafe to=+256... body="Studio Cafe code: 482913. Expires in 5 min..."`.

Errors always look like `{ "error": { "code": "ITEM_UNAVAILABLE", "message": "..." } }`.

### Auth

| Endpoint | Body | Success | Errors (`error.code`) |
| --- | --- | --- | --- |
| `POST /api/auth/otp/send` | `{ phone }` (E.164) | `202 { expiresInSec, resendInSec }` | `OTP_RESEND_TOO_SOON` (429, 30s cooldown), `OTP_SEND_LIMIT` (429, 5 per hour) |
| `POST /api/auth/otp/resend` | `{ phone }` | same as send | same as send |
| `POST /api/auth/otp/verify` | `{ phone, code, rememberDevice? }` | `200 { token, user }` | `OTP_INVALID` (400, `details.attemptsRemaining`), `OTP_LOCKED` (429), `OTP_EXPIRED` (410) |
| `POST /api/auth/login` | `{ email, password, rememberDevice? }` | `200 { token, user }` | `INVALID_CREDENTIALS` (401) |

Codes are 6 digits, valid for 5 minutes, and stored only as an HMAC hash. Each code allows 5 tries, and sending a new code replaces the old one. The first successful verify for a number creates a `CUSTOMER` account. The session token lasts 30 days with "Keep me signed in", otherwise 12 hours.

Seeded accounts:
- **Staff** sign in by email with `SEED_STAFF_PASSWORD` from `.env`: `kitchen@studiocafe.test`, `admin@studiocafe.test` and `rider@studiocafe.test`.
- **The customer** (`+15550000001`) signs in by phone.

### Menu (public)

| Endpoint | Returns |
| --- | --- |
| `GET /api/menu/categories` | `[{ id, name, itemCount }]` in display order: Starters, Mains, Drinks, Dessert |
| `GET /api/menu/items?category=mains` | Dishes with `priceCents`, `prepTimeMin`, `isAvailable`, `isVegan`, `isGlutenFree`, `hasOptions`, `allergens: [{ code, name }]` (from `menu_item_allergens`). Sold-out dishes are included with `isAvailable: false`. |
| `GET /api/menu/items/:id` | One dish plus `optionGroups: [{ name, options: [{ id, name, priceDeltaCents, isDefault }] }]`, or 404 `NOT_FOUND` |
| `GET /api/menu/status` | `{ isOpen, opensAt, closesAt, timeZone, label }` from `restaurant_settings` (`opens_at`, `closes_at`, `timezone`) |

The kitchen-only `stationLabel` is never included in these responses.

### Cart (signed in, or a guest)

Guests get a signed, httpOnly `studio_cafe_cart` cookie holding their cart id. Every cart endpoint accepts `?fulfillment=DINE_IN|PICKUP|DELIVERY` (default `DINE_IN`) and returns `{ items, totals, deliveryFeeCents }`, where `totals` comes from `calculateTotals`.

| Endpoint | Body | Notes |
| --- | --- | --- |
| `GET /api/cart` | | Re-reads current menu prices. Lines that sold out stay visible but aren't charged. |
| `POST /api/cart/items` | `{ menuItemId, portionOptionId?, quantity (1-20), notes? (≤200) }` | Identical lines merge. Errors: `ITEM_UNAVAILABLE` (409), `NOT_FOUND` (404), `INVALID_OPTION`, `QUANTITY_LIMIT` |
| `PATCH /api/cart/items/:id` | `{ quantity (0-20) }` | `0` removes the line |
| `DELETE /api/cart/items/:id` | | |
| `PUT /api/cart/table` | `{ table: number | null }` | Saves the diner's table (from the QR code) on the cart and in a signed `studio_cafe_table` cookie. Whole numbers 1 to `table_count`, else 400 `INVALID_TABLE`. `null` clears it. `GET /api/cart` returns `tableNumber`. |
| `POST /api/cart/merge` | | Signed in only. Adds the guest cart's lines into the account's cart (matching lines sum, max 20), and moves the guest's orders to the account |

### Restaurant (public)

`GET /api/restaurant` returns `{ name, address, tableCount, allowCashOnDelivery, deliveryAvailable, deliveryUntil, deliveryFeeCents, serviceFeeCents, taxRateBps, pricesIncludeTax, taxLabel, currency: { code, symbol, decimals, locale }, defaultPhoneCountryCode, enabledMobileProviders, status, timeZone }`, all from `restaurant_settings`.

### Orders (signed in, or a guest)

Guests can see only their own orders, through the same signed cookie as their bag. Someone else's order returns 404. `:id` can be the order id or its number (`SC-8001`).

| Endpoint | Body | Notes |
| --- | --- | --- |
| `POST /api/orders` | `{ fulfillmentType, tableNumber?, deliveryAddress?, saveAddress?, contactPhone, idempotencyKey }` | Re-reads and re-prices the bag, then creates the order (`PENDING_PAYMENT`) and its item snapshot in one transaction. The database assigns the order number and logs the first status event. Returns `201 { orderId, publicId, totals }`, or `200` with the same order if that `idempotencyKey` was used before. The bag is cleared only when payment succeeds. Errors: `RESTAURANT_CLOSED`, `DELIVERY_UNAVAILABLE`, `EMPTY_CART`, `ITEM_UNAVAILABLE` (`details.itemId`), `PRICE_CHANGED`, `INVALID_TABLE`, `SIGN_IN_REQUIRED`, `VALIDATION_ERROR` |
| `GET /api/orders` | | Your orders, newest first |
| `GET /api/orders/:id` | | Full detail: items, totals, timestamps, `timeline` (from `OrderStatusEvent`), payment, `timeZone`. Owner or staff only. |
| `POST /api/orders/:id/cancel` | | Diner, while `PENDING_PAYMENT` or `CONFIRMED`. Paid orders are refunded. |
| `POST /api/orders/:id/rating` | `{ rating (1-5), comment? }` | Owner, once, after `COMPLETED` |
| `POST /api/orders/:id/reorder` | | Owner only. Adds the order's dishes to the bag at today's prices and options. Returns `{ added, skipped: [{ name, reason }] }` (sold out, no longer on the menu, option gone). |
| `POST /api/orders/:id/send-receipt` | | Owner or staff. Sends the receipt again by SMS (and email if the account has one). 3 per hour per order (429 `RATE_LIMITED`). Returns the masked destinations. |
| `GET /api/orders/:id?token=…` | | Receipt link from the SMS / email: read-only, no sign-in needed (guests). Valid 30 days (410 `RECEIPT_LINK_EXPIRED` after); a wrong or tampered token looks like a missing order (404). The phone number is masked. |
| `POST /api/orders/:id/call-staff` | | Dine-in orders in progress; tells the kitchen |
| `PATCH /api/orders/:id/status` | `{ status }` | Staff. KITCHEN and ADMIN: accept, ready, complete, recall (READY → PREPARING), cancel a confirmed order. RIDER: complete delivery orders only. Follows the state machine (`INVALID_STATUS_TRANSITION`), writes an `OrderStatusEvent`, and emits `order:status`. |

### Ratings (public)

`GET /api/ratings/summary` returns `{ average, count, recent }`. `average` (one decimal) is `null` until there are 5 ratings. `recent` holds up to 5 of the newest 4 and 5 star comments, trimmed to 160 characters, with first names only ("Guest" otherwise); phone numbers and emails are removed from comments.

### Payments

| Endpoint | Body | Notes |
| --- | --- | --- |
| `POST /api/payments/:orderId/pay` | `{ provider: "CARD", card: { token } }` (mock) · `{ provider: "CARD", checkout: "hosted" }` (Flutterwave) · `{ provider: "MOBILE_MONEY", mobile: { provider, phone } }` · `{ provider: "PAY_AT_COUNTER" }` · `{ provider: "CASH_ON_DELIVERY" }` | Charges the saved total. Each attempt is a row in `payments`. The response `status` is one of: `PAID`, `FAILED` (with `failureReason`), `PENDING_CUSTOMER_APPROVAL` (with `authorizationUrl` when the provider gives one), `UNPAID_AT_COUNTER` or `REDIRECT` (with `redirectUrl`, the hosted card checkout). Errors: `ALREADY_PAID`, `PAYMENT_IN_PROGRESS`, `METHOD_NOT_ALLOWED` (pay at counter for delivery, or cash on delivery when `allow_cash_on_delivery` is off, or a mobile network not in `enabled_mobile_providers`), `WRONG_NETWORK` (a Ugandan number on the other network), `ORDER_EXPIRED` (410), `PAYMENT_PROVIDER_ERROR` (502) |
| `GET /api/payments/:orderId/status` | | `{ orderStatus, payment }`. Checks the provider for pending mobile money. |
| `POST /api/payments/:orderId/cancel` | | Stop waiting for a mobile money approval |
| `POST /api/payments/webhook` | the provider's raw JSON | Checks the signature (Flutterwave: `verif-hash` header = your dashboard "Secret hash"; mock: HMAC-SHA256 in `X-Signature`), 401 if wrong. Logs the event once in `payment_webhook_events` (unique provider + event id), then **verifies the transaction with the provider's API** before anything changes. Always 200 for genuine events, including duplicates. |

The gateway interface is `apps/api/src/modules/payments/gateway.ts`, chosen by `PAYMENT_GATEWAY`: `MockGateway` (development, tests) or `FlutterwaveGateway`. To add Pesapal, write a class implementing `PaymentGateway` and add one `case` in `createGateway()`.

## Pilot launch (go-live Part 4)

- **Pilot mode** (Admin > Settings > Pilot): early-access banner with a "Give feedback" link, a cap on active orders (new customers get "We're very busy right now…" and the kitchen is alerted), and optional dine-in tables. **Pause ordering** (top of Settings) stops new orders instantly with a reason and expected return time; existing orders continue.
- **Feedback** from the footer, the receipt and the banner goes to `contact_messages` (`type = 'pilot_feedback'`). The dashboard's **Pilot health** card shows today's orders, payment success, confirmed-to-ready time, waits over 15 minutes, failed SMS and open feedback.
- **Daily summary** to `OWNER_EMAIL` / `OWNER_PHONE` at closing time + 15 minutes, including the **data-integrity check** (`npm run integrity` on demand).
- **Kitchen offline:** persistent banner, last orders kept on the tablet, taps queued and synced (server wins, with a note of what changed), **Print all active**, and the paper slip `docs/PAPER_ORDER_SLIP.html`.
- **Load test** (staging only): `npm run load:staging`; see `scripts/load/README.md`.
- **Team documents** in `docs/`: LAUNCH_CHECKLIST, PILOT_PLAN, STAFF_GUIDE_KITCHEN, STAFF_GUIDE_COUNTER_AND_RIDER, ADMIN_GUIDE, RUNBOOK, SUPPORT_SCRIPTS.
- **Migration `10_pilot_mode`** (additive): pilot and pause columns on `restaurant_settings`; `type` and `order_public_id` on `contact_messages`, whose `phone` is now optional.

## Production: deploy, security, CI (go-live Part 3)

- **Deploy on Vercel (website + API in one project):** [docs/DEPLOY_VERCEL.md](docs/DEPLOY_VERCEL.md). Alternative with the API on Render (Docker, `render.yaml`, real-time WebSockets): [docs/DEPLOY.md](docs/DEPLOY.md). The database is on Neon. GitHub Actions runs CI on every pull request, deploys staging on merge to main, and deploys production after a manual approval.
- **Variables:** [docs/ENVIRONMENTS.md](docs/ENVIRONMENTS.md). In production the API refuses to start, with a list of problems, on: missing, short or placeholder secrets, the mock gateway, console SMS, a non-https `WEB_ORIGIN`, or no `sslmode=require`. Migrations use `DIRECT_URL` and the app uses the pooled `DATABASE_URL`.
- **Security:**
  - Strict security headers and CSP on the API and the site; CORS and a CSRF origin check limited to `CORS_ORIGIN`.
  - Per-IP rate limits; staff lockout after 5 failed passwords in 15 minutes (15-minute lock, generic message).
  - Temporary passwords (first admin from `npm run db:seed:prod`, new staff, resets) must be changed at first sign-in, at `/change-password`.
  - `src/authorization.test.ts` calls every route as every role.
- **Observability:**
  - JSON logs with request ids, plus `metric` log lines and `GET /metrics` (with `METRICS_TOKEN`).
  - Sentry releases with web source maps.
  - Alerts: [docs/ALERTS.md](docs/ALERTS.md).
- **Scripts:** `npm run lint`, `npm run db:migrate:deploy`, `npm run db:seed:prod`, `npm run smoke` (`API_URL` and `WEB_URL`), `npm run scan:secrets`, `npm run check:csp`.
- **Migration `9_security_hardening`** (additive) adds these `users` columns: `failed_login_count`, `failed_login_window_start`, `locked_until` and `must_change_password`.

## Real payments and SMS (go-live Part 2)

**Payments (Flutterwave).**
- **Card:** hosted checkout. `POST /pay { provider: "CARD", checkout: "hosted" }` returns `status: "REDIRECT"` with Flutterwave's page. The diner pays there and comes back to `/orders/:id`, which shows "Confirming your payment…" while our API verifies. Card numbers never touch our server: the pay endpoint rejects any card fields.
- **Mobile money (MTN / Airtel Uganda):** `POST /charges?type=mobile_money_uganda`. Keeps the existing 2-minute "approve on your phone" screen, adds Flutterwave's approval-page link, then polls, listens for the webhook, and supports cancel and timeout.
- **References:** every attempt gets its own reference, `<publicId>-<attempt>` (`SC-8001-1`, `SC-8001-2`). The payment row is written before the provider is called, so a double tap gets 409 `PAYMENT_IN_PROGRESS`.
- **Only server-side verification marks a payment PAID:** Flutterwave's verify API must say `successful`, for our reference, for exactly the order total, in UGX. Webhooks, polling, the return from checkout and the reconciliation job are only triggers to verify. A mismatch is logged and recorded in the audit log, and the payment is marked "refund needed". The order is not confirmed.
- **Jobs:**
  - Every 5 minutes, PENDING payments older than 3 minutes are verified with the provider (`reconcilePendingPayments`).
  - The unpaid-order job cancels an order only after checking it has no successful payment.
  - If the provider can't be reached, it waits.
- **Edge cases:**
  - The diner approves after cancelling: the payment is still recognised and confirms the order.
  - A payment lands after the order was cancelled, or a second payment arrives for a paid order: it is kept, marked "refund needed", and the order is flagged.
- **Refunds are record-only for now:** refund in the Flutterwave dashboard, then use **Admin > Orders > Mark refunded** with a reason. `TODO(refunds)` in `flutterwaveGateway.ts` marks where the provider refund API goes.
- **Test mode:** `PAYMENT_ENV=sandbox` shows a **TEST MODE** ribbon in the admin. In production, `PAYMENT_ENV=live` refuses to start if a key is missing or is a test key.
- **Manual test steps:** [docs/PAYMENT_SANDBOX_TEST.md](docs/PAYMENT_SANDBOX_TEST.md).

**SMS (Africa's Talking).**
- `SMS_PROVIDER=africastalking` with `SMS_USERNAME`, `SMS_API_KEY` and `SMS_SENDER_ID`. `console` prints in development; `twilio` is a placeholder.
- **Retries:** up to 3 attempts with backoff on temporary errors.
- **`sms_log`:** every text, sent, failed or blocked, is recorded with the masked number and template name. Texts and codes are never stored.
- **Templates:** `smsTemplates.ts`, one segment each: sign-in code, order confirmed, order ready, receipt link.
- **Sign-in fallback:** if the code can't be sent, sign-in says "We couldn't send the code. Try again or use email sign-in." (503 `OTP_SEND_FAILED`).
- **Cost control:**
  - Per phone: 30-second cooldown and 5 per hour.
  - Per IP: 30 per hour.
  - `SMS_DAILY_LIMIT`: at 80% an audit entry appears on the admin dashboard; at 100% order texts stop; sign-in codes may use 20% extra.
- **Sender ID:** in Uganda an alphanumeric sender ID such as "StudioCafe" has to be **registered and approved through Africa's Talking** before live texts show it. Until then, texts may be rejected (`InvalidSenderId`) or show a default sender. The sandbox doesn't use sender IDs, so `from` is left out there.

Migration `8_real_payments_sms` (additive, applied with `npm run db:migrate`) adds these `payments` columns: `gateway`, `provider_transaction_id`, `refund_required`, `refund_reason` and `refunded_at`. It also adds a partial index for pending payments and the `sms_log` table.

### Kitchen and menu availability (KITCHEN or ADMIN)

| Endpoint | Notes |
| --- | --- |
| `GET /api/kitchen/orders` | `{ new, preparing, ready, completed (last 10 min), staffRequests, stats: { completedToday, averageTicketMinutes }, serverTime }`. Never includes `PENDING_PAYMENT`. |
| `POST /api/kitchen/staff-requests/:id/resolve` | Marks a "call for staff" request done (`staff_requests.resolved_at`). |
| `PATCH /api/menu/items/:id/availability` `{ isAvailable }` | Sold-out toggle. Emits `menu:availability` so open menus update. |

### Live updates (Socket.IO at `/socket.io`)

- **Rooms:** `user:{id}`, `kitchen` (staff), and `order:{id}`. Clients join an order's room with `order:subscribe`, and access is checked on the server.
- **Events:**
  - `order:confirmed` (kitchen)
  - `order:status` (customer and kitchen)
  - `payment:updated` (customer)
  - `menu:availability` (everyone)
  - `staff:request` (kitchen)
- **SMS:** sent when an order is confirmed and when it's ready, for example "Studio Cafe: your order #SC-8001 is ready for pickup." It prints to the API console in development.

## Brand

The brand lives in one file, `packages/shared/src/brand.ts`: name ("Studio Cafe"), short name ("Studio"), monogram ("SC"), slugs, order prefix ("SC"), demo email domain and tagline. Screens, emails, SMS, receipts, kitchen tickets and page titles read it from there, or the restaurant's own name from `GET /restaurant` (`restaurant_settings.name`, editable in Admin > Settings). Translations use a `{{brand}}` placeholder. Never type the name directly in a component.

- **Logo and icons:** `npm run brand:assets -w @studio-cafe/web` regenerates `logo.svg`, `logo-mark.svg`, the favicons, the home-screen icons and `og-image.png` from `brand.ts` (script: `apps/web/scripts/make-brand.mjs`). To use your own artwork instead, replace the files in `apps/web/public` with the same names and sizes.
- **Order numbers** start with "SC-" (`#SC-8001`). Orders placed before the rename keep their original number: history is never rewritten, and lookups accept any two-letter prefix. `apps/api/prisma/optional/rename-test-order-ids.sql` renames old numbers on a test database only; it is never run by migrations.
- **SMS sender ID:** `SMS_SENDER_ID` (default "StudioCafe", 10 characters; the limit is 11 letters or digits). Register it with your SMS provider before launch.
- **Guard:** `npm run check:brand` (also part of `npm test` and the web build) fails if the previous name, monogram or order prefix appears in source, docs, public assets or the built site. The only exceptions are the migrations already applied (`0_` to `5_`), and `6_brand_rename`, where the old values appear only as what is being replaced.
- **Folder name:** the project folder is still `restaurant-system`; `studio-cafe` would match the package names. Rename it yourself if you like (close editors and dev servers first, then run `npm install`).

Migration `apps/api/prisma/migrations/6_brand_rename/migration.sql` (applied with `npm run db:migrate`, safe to run more than once) sets `restaurant_settings.name` (only if it still has the previous default) and its column default to "Studio Cafe", replaces the previous name in other settings text, makes new order numbers start with "SC-" (same sequence, so numbers never repeat), and moves the demo staff accounts to `@studiocafe.test`.

## Admin guide (/admin, ADMIN only)

Sign in as an ADMIN (e.g. `admin@studiocafe.test` with `SEED_STAFF_PASSWORD`) and open `/admin`. Every page is guarded twice: the website shows a 403 page to other roles, and every `/api/admin/*` endpoint checks the role again (401 signed out, 403 for customers, kitchen and riders). The admin always uses the real API and database; it has no mock mode. It works on phones (menu button, slide-out sidebar), tablets and laptops (sidebar and a header with your name and a sign-out menu).

Sidebar: **Dashboard, Orders, Menu, QR codes, Staff, Settings**, and under "More": Messages, Categories, Payments, Customers, Reports.

- **Dashboard.** Choose Today, Yesterday, 7 days, 30 days or a custom range (whole days in the restaurant's time zone). Cards: total sales (completed and paid orders), orders, average order, orders by fulfillment, unpaid at the counter, average prep time (confirmed to ready), average rating and live orders. Charts: sales per hour (one day) or per day, orders by status right now, best-selling dishes (top 10 by quantity or revenue) and payment methods. Every chart has a "View as table" option. "Needs attention" lists orders waiting for payment over 10 minutes, orders preparing over 20 minutes, open staff calls and new contact messages. "Latest changes" shows the audit log. Numbers come from `GET /api/admin/stats` (grouped SQL queries, cached for 30 seconds) and refresh when orders change.
- **Orders.** Search by order number or phone; filter by status, fulfillment, payment status and dates; sort by date, status or total; 25 per page; **Export CSV** with the same filters (up to 5,000 rows, safe to open in Excel). Click an order for the items, totals, payments, the status timeline (who changed what, when) and the customer's contact details. Actions: **Cancel** (with a reason; only before the kitchen starts, card payments are refunded through the payment provider), **Mark as paid** (for pay-at-counter and cash on delivery) and **Flag refund** (a record only: money is returned outside the app until a real payment gateway is connected).
- **Menu.** Dishes and Categories tabs. Edit a dish's name, description, category, price, prep time, vegan and gluten-free flags, **allergens**, kitchen station (internal), availability, display order and options (one default per group). Checks run in the browser (zod) and again on the server. Changing a price shows a summary first. Orders keep the price they were sold at (order lines are snapshots). A dish that appears in past orders can't be deleted: archive it. Categories: create, rename, show or hide, and reorder by dragging rows or with the up and down buttons.
- **Photos.** JPG, PNG or WebP up to 5 MB. You crop to 4:3 (drag or arrow keys, zoom slider); the browser makes 960×720 and 480×360 WebP files, and the server checks both are real WebP images of exactly those sizes before storing them. Storage is local disk in development, or an S3-compatible bucket in production (see below). Server-side resizing with `sharp` is planned once it can be installed (the npm registry was unreachable); browsers that can't make WebP upload the original file instead.
- **QR codes.** One code per table (from Settings > table count), each with "Table 04", the restaurant name and "Scan to order", pointing to `{VITE_SITE_URL}/menu?table=04`. Print 6 per A4 page or one large per page; **Download PDF** opens the print dialog (choose "Save as PDF"). Preview one table and copy its link. Set `VITE_SITE_URL` before printing, or the codes point at the address you're using.
- **Staff.** Kitchen, rider and admin accounts with role, last sign-in and status. **Add staff** creates the account and shows a temporary password once (stored only as a bcrypt hash; 10+ characters with letters and digits). **Reset password** issues a new one. **Deactivate** signs the person out and blocks sign-in; accounts are never deleted. You can't deactivate or demote yourself, and the last active admin can't be removed.
- **Settings.** Name, address, contact details, social links, opening hours (time pickers), time zone, tax rate, service and delivery fees, delivery and cash on delivery, table count and payment time limit. The server checks ranges. A preview shows how a sample order's total changes. Changes apply to the next request without a redeploy.
- **Messages.** Contact-form messages, newest first, with **Mark as handled**.
- **Audit log.** Every admin change (dishes, options, prices, categories, settings, staff, order actions, messages) is written to `admin_audit_log` with who, when, and the values before and after. Passwords are never logged.

**Kitchen tickets.** Each order card on the kitchen screen has **Print ticket**, and the header has **Print all new**. Tickets are laid out for 80 mm thermal paper (order number, fulfillment and table, items with quantities, notes in bold, times). It uses the browser's print dialog: set the receipt printer as default and turn off headers and footers. No drivers are needed.

**Riders (/rider).** Ready delivery orders with the address (opens a map), tap-to-call phone number, notes, items and any cash to collect. **Mark delivered** completes the order (riders can only do this, and only for delivery orders). The list updates live.

### Photo storage

| Variable | Purpose |
| --- | --- |
| `STORAGE_PROVIDER` | `local` (default: `UPLOAD_DIR` on the API server) or `s3` |
| `STORAGE_ENDPOINT` | S3 endpoint, e.g. `https://<account-id>.r2.cloudflarestorage.com` (R2) or `https://<project>.supabase.co/storage/v1/s3` (Supabase) |
| `STORAGE_BUCKET` | Bucket name |
| `STORAGE_KEY`, `STORAGE_SECRET` | Access key with write access to the bucket |
| `STORAGE_REGION` | Optional, default `auto` (R2); use your region for AWS or Supabase |
| `PUBLIC_ASSET_URL` | Public URL photos are served from (the bucket's public URL or your CDN) |

The S3 client signs requests with AWS Signature V4 (checked against AWS's published example in the tests). On hosts whose disk is wiped on redeploy, use `s3`.

### Migration 5: admin tools

Applied to Neon with `npm run db:migrate` (`prisma migrate deploy`). Additive only, safe to run more than once:

```sql
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  action     text NOT NULL CHECK (action ~ '^[a-z_]+(\.[a-z_]+)*$'),
  entity     text NOT NULL CHECK (char_length(entity) <= 40),
  entity_id  text CHECK (char_length(entity_id) <= 100),
  before     jsonb,
  after      jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_admin_audit_created ON admin_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS ix_admin_audit_entity  ON admin_audit_log (entity, entity_id);

ALTER TABLE users  ADD COLUMN IF NOT EXISTS last_sign_in_at   timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason     text CHECK (char_length(cancel_reason) <= 300);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_flagged_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_note       text CHECK (char_length(refund_note) <= 300);

CREATE INDEX IF NOT EXISTS ix_orders_created        ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS ix_orders_status_created ON orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_payments_paid_at      ON payments (paid_at) WHERE status = 'PAID';
```

### Admin API

| Endpoint (all ADMIN only) | Notes |
| --- | --- |
| `GET /api/admin/stats?from=&to=` | Dashboard numbers for local days `YYYY-MM-DD` (max one year), cached 30 s |
| `GET /api/admin/attention`, `GET /api/admin/audit?limit=` | Needs attention; latest audit entries |
| `GET /api/admin/orders`, `GET /api/admin/orders.csv` | `?status&fulfillment&paymentStatus&from&to&search&sort=createdAt\|total\|status&order&page&pageSize` |
| `GET /api/admin/orders/:id`, `POST …/cancel {reason}`, `POST …/mark-paid`, `POST …/refund-flag {note}` | Detail and actions |
| `GET/POST /api/admin/menu/items`, `GET/PATCH/DELETE /api/admin/menu/items/:id` | Dishes, incl. `allergenCodes`. PATCH `{ isActive: false }` archives; DELETE is refused (409 `IN_ORDER_HISTORY` / `IN_CARTS`) when the dish is in use |
| `POST /api/admin/menu/items/:id/options`, `PATCH/DELETE …/options/:optionId` | Options, one default per group |
| `GET/POST /api/admin/categories`, `PATCH/DELETE …/:id`, `PUT /api/admin/categories/order {ids}` | Categories and their order |
| `POST /api/admin/uploads/menu-photo {large, small}` | Base64 WebP 960×720 + 480×360; returns `{ url }` (`POST …/menu-image` with raw bytes still works) |
| `GET/POST /api/admin/staff`, `PATCH /api/admin/staff/:id`, `POST …/reset-password` | Staff accounts |
| `GET /api/admin/messages?status=new\|handled\|all`, `PATCH …/:id {handled}` | Contact messages |
| `GET/PATCH /api/admin/settings` | `restaurant_settings` |
| `GET /api/admin/overview`, `/payments`, `/customers`, `/reports/sales?days=` | Earlier read-only views |
| `GET /api/rider/orders` | RIDER and ADMIN: ready delivery orders |

### Testing the admin

- `npm test` runs every API and web test (role guards on every admin endpoint and page, menu, uploads, staff rules, audit log, CSV, QR sheet, tickets, rider).
- `npm run test:sql -w @studio-cafe/api` checks the dashboard SQL against the PostgreSQL in `.env` using temporary tables inside a transaction that is rolled back: nothing is written.
- `npx playwright test --project=fullstack` (in `apps/web`) runs the real API on an in-memory database (`apps/api/src/test/e2e/server.ts`, never a real database) with the website: an admin changes a price, a new order uses it, an old receipt keeps the old price; and every admin page is checked at 390, 768 and 1280 px.

## Public site: trust pages, brand and SEO

- **Pages:** `/terms`, `/privacy` and `/refunds` are starter templates; have a lawyer review them before launch. `/contact` has the contact form, which stores messages in `contact_messages` (5 per hour per IP). `/faq`, `/closed` and a branded 404 are also public. A global error boundary shows a 500 page instead of a blank screen.
- **Footer:** shown on desktop, on sign-in and on the public pages. It lists only the contact details and social links that are filled in.
- **Contact details:** edit them in **Admin > Restaurant Settings > Contact and social**: phone, WhatsApp, email, Instagram, Facebook, TikTok, Google Maps link, latitude/longitude and the opening-hours text. They come from the new `restaurant_settings` columns (migration `3_contact_and_social`) through `GET /api/restaurant`.
- **Legal placeholders:** text in `apps/web/src/features/site/legalContent.ts`. `{{COMPANY_NAME}}`, `{{ADDRESS}}`, `{{CONTACT_EMAIL}}` and `{{CONTACT_PHONE}}` fill in from settings. Replace `{{LEGAL_ENTITY_NAME}}`, `{{JURISDICTION}}`, `{{EFFECTIVE_DATE}}`, `{{DATA_RETENTION_PERIOD}}` and `{{REFUND_WINDOW}}` in that file. Until you do, they show highlighted on the page.
- **Your logo:** replace these files in `apps/web/public`, keeping the same names and sizes:

  | File | Size | Used for |
  | --- | --- | --- |
  | `logo.svg` | any (wide) | full logo |
  | `logo-mark.svg` | square | footer, page headers, favicon in modern browsers |
  | `favicon.ico` | 16 and 32 px | browser tab |
  | `favicon-32.png` | 32 × 32 | browser tab |
  | `apple-touch-icon.png` | 180 × 180, square corners | iPhone home screen |
  | `icon-192.png`, `icon-512.png` | 192 / 512 | Android, installed app |
  | `icon-maskable-512.png` | 512, logo inside the central 80% | Android adaptive icon |
  | `og-image.png` | 1200 × 630 | link previews (WhatsApp, Facebook, X) |

- **SEO:** set `VITE_SITE_URL` in `.env` to your domain; it's used for canonical links, share tags, `robots.txt` and `sitemap.xml` (generated by `apps/web/seo.plugin.ts`). Each page sets its title ("Menu | Studio Cafe") and description through `<Seo>` (`apps/web/src/lib/seo.tsx`). Cart, checkout, payment, orders, kitchen and admin are `noindex`. The sign-in and menu pages include a schema.org `Restaurant` JSON-LD built from `GET /api/restaurant`.

## Landing page, QR tables, filters, allergens, order again

- **Landing page (`/`):** hero, how it works, 6 featured dishes (the first available ones by `sort_order`), hours and location with Open in Maps, guest ratings and the footer. Signed-in kitchen staff go to `/kitchen`, admins to `/admin`, riders to `/rider`. Diners can still open `/menu` directly.
- **Table QR codes:** each table's code points to `{VITE_SITE_URL}/menu?table=04`. A valid table is remembered for the browser tab and in the API's signed cookie and cart, shown as a "Table 04" chip with **Change**, and prefills Dine-in at checkout. An invalid number shows a toast and is ignored. `apps/web/src/lib/qr.ts` makes the QR code as an SVG (`qrSvg(tableUrl(origin, 4))`). It is a small built-in encoder because the `qrcode` package couldn't be installed (the npm registry was unreachable); it is tested against the published QR test values, and you can swap in `qrcode` later.
- **Menu search and filters:** search box (names and descriptions), Vegan, Gluten-free, Available now and "Hide allergens". All of it is kept in the URL (`?q=&vegan=1&gf=1&avail=1&no=gluten,dairy`), so refresh and shared links keep the filters.
- **Allergens:** 12 allergens in `allergens` and `menu_item_allergens` (migration `4_allergens`). **The seeded values are a starting point from the dish descriptions. Ask the kitchen to confirm them.** Item Detail shows "Contains" and menu cards have an info popover. Both say "Ask staff if you have an allergy."
- **Order again:** on past orders and on a completed order's receipt. Opens the bag with a toast saying what was added and what was unavailable.

## Installable app, offline, receipts, languages, analytics, monitoring

**Install on a phone (PWA).** The service worker only runs in a production build over HTTPS (or on localhost).
1. `npm run build -w @studio-cafe/web`, then serve `apps/web/dist` over HTTPS (your host, or for a quick test `npx vite preview --host` behind an HTTPS tunnel such as Cloudflare Tunnel or ngrok).
2. Android (Chrome): open the site, place an order until it's completed, or visit twice. The "Add Studio Cafe to your home screen" card appears on the menu; tap **Add to home screen**. Chrome's menu > **Install app** also works.
3. iPhone (Safari): same trigger; the card shows **Share > Add to Home Screen**.
4. Open it from the home screen: it starts at `/menu` without browser bars. Turn on airplane mode: the menu still opens (photos you've seen are cached), and the bar "You're offline. Reconnecting…" appears. Pay and Place order are disabled until you're back online; bag changes made offline are sent on reconnect.
5. After a deploy, open the app: "New version available. Refresh" appears.

What the service worker caches (`apps/web/src/pwa/swRoutes.ts`): the app shell (precached), menu photos (stale-while-revalidate), and public menu / restaurant / ratings data (network-first, offline fallback). It never caches `/orders`, `/payments`, `/cart`, `/auth`, `/users`, `/admin`, `/kitchen`, receipt links, requests with a sign-in token, or anything that isn't a GET. It's hand-written (`src/pwa/sw.ts`, built by `apps/web/pwa.plugin.ts`) because `vite-plugin-pwa` couldn't be installed (npm registry unreachable).

**Receipts.** When payment confirms an order, and again when it's completed, the customer gets an SMS with a link to `/orders/:id/receipt?token=…` (valid 30 days, works for guests without signing in), and an email too if their account has an email address. The receipt screen has a **Send receipt** button (3 per hour per order).

| Variable | Purpose |
| --- | --- |
| `EMAIL_PROVIDER` | `console` (development: the email is printed in the API log), `resend` or `sendgrid` |
| `EMAIL_API_KEY` | API key for Resend or SendGrid |
| `EMAIL_FROM` | Sender, e.g. `Studio Cafe <receipts@studiocafe.com>` (a domain verified with your provider) |
| `RECEIPT_LINK_SECRET` | Signs receipt links. **Required in production** (32+ random characters); changing it invalidates links already sent |
| `WEB_ORIGIN` | Optional. Website address used in links (defaults to the first `CORS_ORIGIN`) |

The email template is `apps/api/src/modules/receipts/receiptEmail.ts` (HTML in the brand style plus a plain-text version).

**Languages.** English is the default. A globe selector in the header and footer switches language (saved on the device). Strings live in `apps/web/src/i18n/locales/en.json`; `lg.json` (Luganda) and `sw.json` (Swahili) are example locales with a few keys and fall back to English. Have native speakers review and complete them, then add the code to `PRODUCTION_LANGUAGES` in `src/i18n/index.ts`: the i18n test then fails if any key is missing. Money, dates and times use Intl for the selected language and the restaurant's time zone. Limitations: dish names and descriptions come from the database and are not translated; some messages built in code (toasts, validation and API errors) are still English-only; and a few sentences are split into several keys around values, which translators should see in context. The i18n layer mirrors react-i18next's API (`t`, `useTranslation`) and can be replaced by it once it can be installed.

**Analytics.** `VITE_ANALYTICS_PROVIDER` = `none` (default), `plausible` or `ga4`, with `VITE_ANALYTICS_ID` (Plausible domain or GA4 id). A small Accept / Decline banner appears when a provider is set, and nothing loads or is sent before Accept. Events: menu_item_viewed, add_to_cart, checkout_started, payment_method_selected, payment_succeeded, payment_failed, order_completed, rating_submitted, reorder_clicked, qr_table_scanned, plus page views. Only allowlisted properties go out (`src/lib/analytics.ts`); values that look like a phone number, email or card number are dropped, and URLs lose their query strings and ids.

**Error tracking.** `SENTRY_DSN` (API) and `VITE_SENTRY_DSN` (website); off when empty. Reports carry the order number and the role as tags, never personal data. Request bodies on `/payments` and `/auth` are never sent, and others are redacted. Both clients are small in-house envelope senders (`apps/api/src/utils/errorTracking.ts`, `apps/web/src/lib/errorTracking.ts`) because the Sentry SDKs couldn't be installed.

**Health and logs.** `GET /health` (also `/api/health`) returns `{ status, db: "up" | "down", time }`, with 503 when the database is down; point your uptime checker at it. The API writes one JSON log line per request with a request id (also sent back as `X-Request-Id`). Logs never include request bodies, query strings, card data, OTP codes or tokens. In development only, the stand-in SMS and email "outbox" prints messages (including sign-in codes) to the API console, as before.

## Tests

```bash
npm test          # shared + API + web unit tests (no database needed)
npm run test:e2e  # Playwright end-to-end test (downloads Chromium on first use: npx playwright install chromium)
```

- **shared:**
  - `calculateTotals` for each fulfillment type.
  - The order state machine: all 36 status pairs, labels and SMS text.
- **api** (services and HTTP routes, against an in-memory Prisma stand-in):
  - Order creation: valid, empty bag, closed, sold out, idempotent retry, bad table or address, price changed.
  - Expiry after 15 minutes.
  - Card, mobile money and pay at counter, including declines.
  - Webhook signature and idempotency, and a refund when payment lands after expiry.
  - Kitchen board and ticket averages.
  - Role guards: a CUSTOMER can't read `/kitchen/orders`, change status or toggle availability.
  - The sold-out toggle.
  - Rejecting card numbers.
- **web:**
  - Checkout validation (table, address, phone) and card validation (Luhn check, expiry, CVC).
  - Tracking steps for each fulfillment type.
  - Receipt formatting (never "13:42 PM").
  - Kitchen timer colours.
  - The full Checkout → Payment → Tracking → Kitchen → Receipt flow, plus the earlier screens.
- **e2e** (`apps/web/e2e/happy-path.spec.ts`): the launch-readiness check.
  1. A customer signs in by phone, adds an in-stock dish, checks out dine-in and pays by card.
  2. The ticket appears on the kitchen screen right away.
  3. The kitchen accepts it, marks it ready and completes it.
  4. The customer sees "Served" and rates the order.

  By default it runs in mock mode on its own Vite server (port 5180). To run it against the real API, point `E2E_BASE_URL` at a running app.

## Folder overview

```
restaurant-system/
  .env.example              Environment variables for both apps (copy to .env)
  apps/
    web/
      tailwind.config.ts    Design tokens (colors, fonts, radius, motion)
      src/
        routes.tsx          Route table and RequireRole guard
        styles/globals.css  Fonts, CSS variables, reduced-motion rules
        components/ui/      Button, Input, Tabs, Checkbox, Card, Badge, Spinner, Alert
        components/layout/  AppShell, TopBar, BottomNav, PlaceholderScreen
        features/
          auth/             Login (built), OTP verify, register, forgot password
          menu/ cart/ checkout/ orders/
          kitchen/ rider/ admin/
        lib/                apiClient, socket (scaffold), format, paths, table
        types/              Web-only types
    api/
      prisma/               schema.prisma, migrations/0_init (the SQL schema) and seed.ts
      scripts/verify-db.ts  npm run db:verify
      src/
        app.ts, server.ts   Express app and HTTP server
        config/env.ts       Validated environment variables
        middleware/         auth (JWT), requireRole, errorHandler, validate
        modules/            auth, users, menu, cart, orders, payments, notifications
        utils/              HttpError, Prisma client, publicId, notImplemented
  packages/
    shared/src/             Role, OrderStatus, FulfillmentType, PaymentMethod, constants
```

Unbuilt API routes respond with `501 Not Implemented`. `GET /api/health` returns `{ "ok": true }`.

## Design rules

- Colors: ink `#111111`, white, orange-500 `#FFB26B`, orange-100 `#FFE9D4`, orange-600 `#F28C38`, border `#E5E1DC`, muted `#6B6B6B`.
- Playfair Display is used for the brand name only; everything else uses Inter.
- 10px radius. Primary buttons have a 1.5px ink border. Text on orange is always black, never white.
- Animations run 200 to 400ms with ease-in-out. With reduced motion turned on, non-essential animation is off (Framer Motion uses `reducedMotion="user"`, and CSS has a global media query).
- Tap targets are at least 44px, and every control shows a visible focus ring.
