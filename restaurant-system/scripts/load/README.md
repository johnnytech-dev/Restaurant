# Load test (staging only)

`load-test.mjs` simulates **40 customers** browsing, ordering and paying at the same time, while **3 kitchen screens** receive live updates. It never charges a real provider: it pays with the mock card token when staging runs the mock gateway, and otherwise uses "pay at counter".

**It refuses to run** unless all of these are true:

- `LOAD_CONFIRM=staging` is set.
- The URL is not a production host. The default list is `api.studiocafe.com`, `studiocafe.com` and `www.studiocafe.com`; set `LOAD_PRODUCTION_HOSTS` or `PRODUCTION_API_URL` if yours differ.
- The API says payments are in test mode (`PAYMENT_ENV=sandbox`).
- The restaurant is open and ordering is not paused.

## Before you run it

1. Use a quiet time on staging. The test leaves about 40 test orders there; complete or cancel them in the staging kitchen screen afterwards.
2. Turn **pilot mode off** on staging (or raise "Most active orders at once" to 60 or more). Otherwise the cap turns customers away; those are reported as `PILOT_BUSY` and don't count as errors.
3. Create a KITCHEN staff account on staging, sign in once to set its password, and use it below.
4. Run it from one computer with a good connection. All customers share that computer's IP, and the API allows 60 payment requests per minute per IP, so keep `CUSTOMERS` at 50 or fewer.

## Run

```sh
LOAD_API_URL=https://api-staging.studiocafe.com \
LOAD_CONFIRM=staging \
LOAD_KITCHEN_EMAIL=kitchen-load@studiocafe.com \
LOAD_KITCHEN_PASSWORD='…' \
node scripts/load/load-test.mjs
```

Optional: `CUSTOMERS=40`, `KITCHENS=3`, `MENU_P95_LIMIT_MS=500`.

## Reading the result

The output has one line per step (menu, dish, cart add, cart, order, pay, track): count, p50, p95 and max milliseconds. Then:

- **socket delivery:** the time from sending the payment to the order appearing on each kitchen screen (it includes the payment request itself).
- **errors:** failed requests, grouped.
- **lost orders:** confirmed orders that a kitchen screen didn't receive within 15 s, or that are missing from the kitchen board.

**It fails (exit code 1)** if:

- the menu p95 is above 500 ms,
- any request fails, or
- any order is lost.

**What to do if it fails:**

- **Slow menu:** check Neon (is the compute size suspended or too small?) and the Render plan. The menu should be served from the pooled `DATABASE_URL`.
- **Lost socket deliveries:** confirm Render keeps WebSockets open and that only one API instance runs (or that `REDIS_URL` is set).
- **Errors `RATE_LIMITED`:** you ran too many customers from one IP. Lower `CUSTOMERS`.
