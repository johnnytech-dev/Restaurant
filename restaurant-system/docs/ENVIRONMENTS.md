# Environments

Three environments. Each one has its own Neon branch, its own secrets and its own provider keys.

- **Development:** your laptop, `.env` at the repo root.
- **Staging:** Render service `studio-cafe-api-staging`, a Vercel preview deployment on `staging.<domain>`, and the Neon branch `staging`.
- **Production:** Render service `studio-cafe-api-production`, Vercel production, and the Neon branch `main`.

**Where values live**

- **Secrets** live only in Render (API), Vercel (web build) and GitHub environment secrets (CI/deploy). They never go in git or in `render.yaml`.
- **Templates:** `.env.example` (repo root, used by `npm run dev`), `apps/api/.env.example` and `apps/web/.env.example`.
- **What happens if a value is wrong:** in production the API **refuses to start** and prints every problem.
  - It refuses if a secret is missing, shorter than 32 characters or still a placeholder, if `PAYMENT_GATEWAY=mock` or `SMS_PROVIDER=console`, if `WEB_ORIGIN` is not https, or if `DATABASE_URL` lacks `sslmode=require`.
  - The web build refuses `VITE_USE_MOCK_API=true` when `APP_ENV=production`.

## API (Render; `.env` in development)

| Variable | Development | Staging | Production | Notes |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | `development` | `production` | `production` | Staging runs the production checks too. |
| `PORT` | `4000` | `4000` | `4000` | |
| `TRUST_PROXY` | unset | `1` | `1` | Behind Render's proxy: real client IP for rate limits and logs. |
| `DATABASE_URL` | Neon dev branch, **pooled** | Neon `staging` branch, pooled | Neon `main` branch, pooled | Host contains `-pooler`; must end with `?sslmode=require`. |
| `DIRECT_URL` | Neon dev branch, direct | `staging`, direct | `main`, direct | Migrations only (`prisma migrate deploy`). Replaces `DATABASE_URL_UNPOOLED` (the start script still accepts the old name; Prisma commands need `DIRECT_URL`). |
| `JWT_SECRET` | any 16+ chars | random 48+ | random 48+ (different) | Also signs cookies. `openssl rand -base64 48` |
| `RECEIPT_LINK_SECRET` | derived | random 48+ | random 48+ | Signs receipt links. |
| `CORS_ORIGIN` | `http://localhost:5173` | `https://staging.studiocafe.com` | `https://studiocafe.com` | Comma-separated. The CSRF origin check uses the same list. |
| `WEB_ORIGIN` | `http://localhost:5173` | `https://staging.studiocafe.com` | `https://studiocafe.com` | Links in SMS and email, and the payment return URL. Must be https in production. |
| `PRELAUNCH` | unset | `true` until accounts exist | `false` once live | Online payments and SMS off; pay at counter. |
| `PAYMENT_GATEWAY` | `mock` | `flutterwave` | `flutterwave` | `mock` is refused in production. |
| `PAYMENT_ENV` | `sandbox` | `sandbox` | `live` | Sandbox shows the TEST MODE ribbon in the admin. |
| `PAYMENT_PUBLIC_KEY` / `PAYMENT_SECRET_KEY` | unset | Flutterwave **test** keys | Flutterwave **live** keys | Live refuses test keys. |
| `PAYMENT_WEBHOOK_SECRET` | dev default | random 32+ (= staging dashboard secret hash) | random 32+ (= live secret hash) | |
| `PAYMENT_BASE_URL` | unset | `https://api.flutterwave.com/v3` | same | |
| `SMS_PROVIDER` | `console` | `africastalking` | `africastalking` | `console` is refused in production. |
| `SMS_USERNAME` / `SMS_API_KEY` | unset | `sandbox` / sandbox key | live app username / live key | |
| `SMS_SENDER_ID` | `StudioCafe` | (ignored in sandbox) | `StudioCafe` (approved) | |
| `SMS_DAILY_LIMIT` | `500` | `100` | `500` (adjust) | |
| `EMAIL_PROVIDER` / `EMAIL_API_KEY` / `EMAIL_FROM` | `console` | `resend` + key | `resend` + key | |
| `STORAGE_PROVIDER` + `STORAGE_*`, `PUBLIC_ASSET_URL` | `local` | `s3` (bucket `…-staging`) | `s3` | Container disks are wiped on deploy: use S3/R2 outside development. |
| `SENTRY_DSN` / `SENTRY_ENVIRONMENT` | unset | DSN / `staging` | DSN / `production` | Release = `SENTRY_RELEASE` or Render's `RENDER_GIT_COMMIT`. |
| `CRON_SECRET` | unset | random 32+ | random 32+ | Protects /api/cron/* (Vercel). |
| `NODEJS_HELPERS` | unset | `0` on Vercel | `0` on Vercel | Lets the API read raw request bodies. |
| `METRICS_TOKEN` | unset | random 32+ | random 32+ | Enables `GET /metrics` (Bearer). |
| `REDIS_URL` | unset | unset | only if more than 1 instance | Socket.IO Redis adapter. |
| `OWNER_EMAIL` / `OWNER_PHONE` | unset | your email | owner's email / phone (+256…) | Daily summary and data-integrity report at closing time + 15 minutes. |
| `ORDER_PAYMENT_TIMEOUT_MINUTES` | unset | unset | unset | Optional override of the admin setting. |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | — | for `db:seed:prod` only | for `db:seed:prod` only | Set them in a one-off shell, not on the running service. |
| `SEED_STAFF_PASSWORD` | demo password | — | — | Development seed only. |

## Web (Vercel project env; `apps/web/.env` in development)

`VITE_` variables are **public**: they are compiled into the JavaScript bundle. Never put a secret in one. CI scans the bundle (`scripts/scan-secrets.mjs`).

| Variable | Development | Staging (Preview) | Production | Notes |
| --- | --- | --- | --- | --- |
| `APP_ENV` | unset | `production` | `production` | Turns on the build guard (no mock mode) and hidden source maps. |
| `VITE_USE_MOCK_API` | `true` or `false` | `false` | `false` | `true` is refused when `APP_ENV=production`. |
| `VITE_REALTIME` | unset (Socket.IO) | `polling` on Vercel (set by the build) | same | No WebSockets on Vercel: screens refresh every 5 s. |
| `VITE_API_URL` | unset (Vite proxy `/api`) | `https://api-staging.studiocafe.com/api` | `https://api.studiocafe.com/api` | Socket.IO connects to the same origin. |
| `VITE_SITE_URL` | `http://localhost:5173` | `https://staging.studiocafe.com` | `https://studiocafe.com` | Canonical links, sitemap, Open Graph. |
| `VITE_SENTRY_DSN` | unset | web DSN | web DSN | Public by design. |
| `VITE_SENTRY_ENVIRONMENT` / `VITE_SENTRY_RELEASE` | — | set by CI | set by CI | The release is the git commit; source maps are uploaded for it. |
| `VITE_ANALYTICS_PROVIDER` / `VITE_ANALYTICS_ID` | `none` | `none` | `plausible` or `ga4` | Only after cookie consent. |

## Domains, cookies and the CSP

Put the API on a **subdomain of the site**, for example `studiocafe.com` and `api.studiocafe.com` (staging: `staging.` and `api-staging.`).

- The guest cart cookie is `SameSite=Lax`. Browsers only send it when the API is on the same site as the page.
- With `vercel.app` + `onrender.com` domains, guest carts would not work.

The site's Content-Security-Policy is in the root `vercel.json`. With the API on the same Vercel domain nothing needs editing; with the API elsewhere, add its domain to `connect-src`.

## Neon branches

- `main`: production. Back it up with point-in-time restore (on by default; check the retention on your plan).
- `staging`: in the Neon console, go to Branches > **Create branch** from `main`. Use it as a schema copy, or reset it from `main` when you need fresh data, and **never** point staging at `main`.
  - Use its pooled string for `DATABASE_URL` and its direct string for `DIRECT_URL` in the staging Render service and the GitHub `staging` environment.
  - If staging holds a copy of production data, anonymise customer phone numbers before sharing access, or create the branch "schema only".
- **Development:** a personal branch (for example `dev-<name>`) from `staging`.
