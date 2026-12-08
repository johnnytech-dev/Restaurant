# Deploying on Vercel (website + API in one project)

The whole app runs as **one Vercel project**, built from the **`restaurant-system` folder** (in this GitHub repository the project sits in that sub-folder):

- **Website:** the static site from `apps/web/dist`.
- **API:** the Express API runs as one serverless function, `api/index.mjs`, under the same domain (`/api/*`, `/health`). Sharing the domain means no CORS setup, and the guest cookie works.
- **Configuration:** everything is in [`vercel.json`](../vercel.json) at the repo root. It sets the install and build commands, the output folder, the API function, the rewrites, the security and cache headers, and the cron jobs.

**What is different from a normal server:**

| Normal server (`render.yaml`, Docker) | On Vercel |
| --- | --- |
| Socket.IO live updates | **Polling:** the kitchen, order tracking and payment screens refresh every 5 seconds (`VITE_REALTIME=polling`, set by the build). New orders still chime on the kitchen screen. |
| Timers: expire unpaid orders every minute, verify pending payments every 5 minutes, daily summary | **Cron endpoints:** `/api/cron/tick` and `/api/cron/daily`, protected by `CRON_SECRET` (see step 4). Unpaid orders are also expired on incoming requests. |
| Photos on the server disk | **Must use object storage** (`STORAGE_PROVIDER=s3`: Cloudflare R2, AWS S3 or Supabase Storage). Vercel's disk is read-only. |
| Migrations when the container starts | **Migrations during the production build** (`scripts/vercel-migrate.mjs`). Preview builds never touch the database. |

## 1. Project settings (Vercel dashboard > your project > Settings)

**General > Build & Development Settings**

- **Root Directory: `restaurant-system`** (Settings > Build and Deployment > Root Directory > Edit, pick the `restaurant-system` folder, Save). That folder holds `vercel.json` and the `api/` function. Building from the repository root fails with "`npm run build` exited with 127" (or a message telling you to set this), and building from `apps/web` gives a blank page or 404.
- **Framework Preset:** Other.
- **Build Command, Output Directory, Install Command:** leave the **Override** switches **off**; `vercel.json` sets them:
  - install: `npm ci`
  - build: `npm run vercel-build`
  - output: `apps/web/dist`
- **Node.js Version:** 20.x (or 22.x).

## 2a. Quick start: pre-launch mode (before your payment and SMS accounts exist)

Set **`PRELAUNCH=true`** to launch the site now and add the providers later. In pre-launch mode:

- **Payments:** card and mobile money are **off**. Customers choose **Pay at the counter**, so nobody gets a fake "paid" order. Delivery can't be paid yet, so switch delivery off in Admin > Settings.
- **SMS is off:** phone sign-in shows "We couldn't send the code. Try again or use email sign-in." Guests can still order at a table, and staff sign in by email.
- **Labels:** the site shows "Online payment opens soon", and the admin shows a **PRE-LAUNCH MODE** ribbon.
- **Photos:** uploads need object storage (`STORAGE_PROVIDER=s3`). Until then, the menu keeps its current photos.

**Minimum variables for Production in pre-launch mode:**

| Variable | Value |
| --- | --- |
| `PRELAUNCH` | `true` |
| `DATABASE_URL` | Neon **pooled** connection string (`…-pooler…`, ending in `?sslmode=require`) |
| `DIRECT_URL` | Neon **direct** connection string (ending in `?sslmode=require`) |
| `JWT_SECRET` | 48 random characters |
| `RECEIPT_LINK_SECRET` | 48 different random characters |
| `CRON_SECRET` | 32+ random characters |
| `NODEJS_HELPERS` | `0` |

To make a random value, run this once for each secret:

```sh
node -e "console.log(require('crypto').randomBytes(36).toString('base64'))"
```

**When your Flutterwave and Africa's Talking accounts are ready:** add their variables (table below), set `PRELAUNCH=false`, and redeploy.

## 2. Environment variables (Settings > Environment Variables)

Add these for **Production**. Use the same names, with test keys, for **Preview** if you use preview deployments.

> In production the API **refuses to start** if a required value is missing, too short or a placeholder. It then lists the problems in the function logs (Vercel > Logs). That's deliberate, so the site never runs with demo payments or console SMS.

| Variable | Value | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Neon **pooled** connection string, ending in `?sslmode=require` | Host contains `-pooler` |
| `DIRECT_URL` | Neon **direct** connection string, ending in `?sslmode=require` | Used only for migrations during the build |
| `JWT_SECRET` | 48 random characters | `openssl rand -base64 48`. Also signs cookies |
| `RECEIPT_LINK_SECRET` | 48 random characters, different from the one above | Signs receipt links |
| `CRON_SECRET` | 32+ random characters | Protects the cron endpoints; Vercel Cron sends it automatically |
| `NODEJS_HELPERS` | `0` | Lets the API read request bodies itself (payment webhook signatures) |
| `PAYMENT_GATEWAY` | `flutterwave` | `mock` is refused in production |
| `PAYMENT_ENV` | `sandbox` (test keys) or `live` | Sandbox shows a TEST MODE ribbon in the admin |
| `PAYMENT_PUBLIC_KEY` / `PAYMENT_SECRET_KEY` | Flutterwave keys | Test keys contain `_TEST` |
| `PAYMENT_BASE_URL` | `https://api.flutterwave.com/v3` | |
| `PAYMENT_WEBHOOK_SECRET` | 32+ random characters | The same value as the "Secret hash" in Flutterwave > Settings > Webhooks |
| `SMS_PROVIDER` | `africastalking` | `console` is refused in production |
| `SMS_USERNAME` / `SMS_API_KEY` | Africa's Talking app username and key | `sandbox` + sandbox key while testing |
| `STORAGE_PROVIDER` | `s3` | Required on Vercel |
| `STORAGE_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_KEY`, `STORAGE_SECRET`, `PUBLIC_ASSET_URL` | Your bucket | Menu photo uploads |
| `EMAIL_PROVIDER` / `EMAIL_API_KEY` / `EMAIL_FROM` | e.g. `resend` + key | Receipt emails (optional) |
| `OWNER_EMAIL` / `OWNER_PHONE` | e.g. `onyangojohnsteven@gmail.com` | Daily summary (optional) |
| `SENTRY_DSN`, `VITE_SENTRY_DSN` | Sentry DSNs | Optional |
| `VITE_ANALYTICS_PROVIDER` / `VITE_ANALYTICS_ID` | `plausible` or `ga4` | Optional |

**Set automatically (don't add them):**

- `NODE_ENV=production` (by Vercel).
- `VITE_USE_MOCK_API=false`, `VITE_REALTIME=polling` and `APP_ENV=production` (by the build command).
- `WEB_ORIGIN`, `CORS_ORIGIN` and `VITE_SITE_URL`: these default to your Vercel production domain. With a **custom domain**, set `WEB_ORIGIN`, `CORS_ORIGIN` and `VITE_SITE_URL` to `https://yourdomain`.

**Don't set:** `VITE_API_URL` (the API is on the same domain) or `TRUST_PROXY`.

After changing variables, **redeploy** (Deployments > ⋯ > Redeploy). `VITE_` values are baked into the website at build time.

## 3. Deploy and check

1. Push to your main branch, or click **Redeploy**.
2. In the build log you should see, in order:
   - the shared and API packages compiling;
   - `[migrate]` applying migrations (production only);
   - the website build, `Brand check passed`, and `Removed … source map file(s)`.
3. **Check the deployment:**
   - **`https://<your-domain>/health`** should show `{"status":"ok","db":"up",…}`. If it shows an error page, open **Logs**: the first lines list any missing variables.
   - **`https://<your-domain>/`:** the landing page loads, the menu shows the real dishes, and the footer shows your address, phone and email.
   - **`https://<your-domain>/admin`:** sign in with your admin account.
4. **Optional:** run the smoke test from your computer:

   ```sh
   API_URL=https://<your-domain> WEB_URL=https://<your-domain> npm run smoke
   ```

## 4. Scheduled jobs (cron)

`vercel.json` already schedules two jobs. On the **Hobby** plan, Vercel runs crons **once a day** only:

- `/api/cron/daily` at 19:15 UTC (**22:15 Kampala**): the owner's daily summary and data check.
- `/api/cron/tick` once a day as a safety net.

Unpaid orders and pending payments need checking **every few minutes**. Use a free external scheduler:

1. Create an account on [cron-job.org](https://cron-job.org) (free).
2. Add a cron job:
   - **URL:** `https://<your-domain>/api/cron/tick`
   - **Schedule:** every 5 minutes.
   - **Request method:** GET.
   - **Advanced > Headers:** `Authorization: Bearer <your CRON_SECRET>`.
3. Save, then click **Test run**. The response should be `{"ok":true,"expired":0,…}`.

On the **Pro** plan you can instead change the tick schedule in `vercel.json` to `*/5 * * * *`.

## 5. Provider dashboards

- **Flutterwave webhook URL:** `https://<your-domain>/api/payments/webhook`
- **Custom domain:** Vercel > Settings > Domains. Add `studiocafe.com` (or yours), then follow the DNS records shown. Then set `WEB_ORIGIN`, `CORS_ORIGIN` and `VITE_SITE_URL` (step 2) and redeploy.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Build fails in seconds: `npm run build` exited with 127, or "Vercel is building from the repository root" | Root Directory is the repository root | Root Directory **`restaurant-system`** (step 1), redeploy |
| Blank page or 404 on every page | Root Directory set to `restaurant-system/apps/web`, or old output settings | Root Directory **`restaurant-system`**, overrides off (step 1), redeploy |
| Build fails: `Refusing a production build: VITE_SITE_URL…` | No production domain yet (first deploy of a new project) | Set `VITE_SITE_URL=https://<project>.vercel.app` and redeploy |
| Build log: `[migrate] WARNING: … not set` | Database variables missing for Production | Add `DATABASE_URL` and `DIRECT_URL` (step 2), redeploy |
| `/health` returns 500 and the logs say `The API will not start in production…` | Required variables missing | Add the ones listed in the log |
| `/health` says `db: down` once, then works | Neon was asleep (auto-suspend) | Normal after idle time; it wakes within seconds |
| Menu photos fail to upload | Local storage on Vercel | `STORAGE_PROVIDER=s3` + bucket variables |
| Kitchen shows orders a few seconds late | Polling mode (no WebSockets on Vercel) | Expected: refreshes every 5 s |

To run the API on a server with real-time WebSockets instead, use `render.yaml` and [DEPLOY.md](DEPLOY.md); the website can stay on Vercel.
