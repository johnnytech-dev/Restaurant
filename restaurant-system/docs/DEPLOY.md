# Deploying Studio Cafe

> **Deploying on Vercel only (website + API in one project)? Follow [DEPLOY_VERCEL.md](DEPLOY_VERCEL.md).** This page describes the alternative: the API on Render (Docker, real-time WebSockets) and the website on Vercel.

**Architecture**

- **API:** Docker on Render (`render.yaml`, `apps/api/Dockerfile`).
- **Website:** Vercel (`vercel.json` at the repo root).
- **Database:** Neon Postgres, with one branch per environment.
- **CI/CD:** GitHub Actions (`.github/workflows`).

All variables are listed in [ENVIRONMENTS.md](ENVIRONMENTS.md) and alerts in [ALERTS.md](ALERTS.md).

```
browser ──https──> studiocafe.com (Vercel: static SPA, CSP, cache headers)
        ──https/wss──> api.studiocafe.com (Render: Docker, /health, Socket.IO)
                         └──TLS──> Neon (pooled DATABASE_URL; DIRECT_URL for migrations)
```

## One-time setup

### 1. Neon

1. Production is your existing project's `main` branch. Copy two connection strings from **Connect**:
   - **pooled** (host has `-pooler`) → `DATABASE_URL`
   - **direct** → `DIRECT_URL`

   Both must end with `?sslmode=require`.
2. Staging: go to **Branches > Create branch**, name it `staging`, parent `main`. Copy its pooled and direct strings for staging.
3. Migrations are applied by CI (`prisma migrate deploy`) and again, as a no-op, by each container at start. Never run `migrate dev`, `migrate reset` or `db push` against Neon.
4. **New empty database only:** after the first deploy has applied the migrations, create the settings row, the categories and the first admin. Use a one-off shell (Render > the service > **Shell**):

   ```sh
   SEED_ADMIN_EMAIL=owner@studiocafe.com SEED_ADMIN_PASSWORD='<12+ random characters>' node prisma/seed.prod.mjs
   ```

   The admin must choose a new password at first sign-in. Then add dishes in Admin > Menu. The existing production database already has its data; do not run this there unless it is empty.

### 2. Render (API)

1. Go to **New > Blueprint** and pick this repository. Render reads `render.yaml` and creates `studio-cafe-api-staging` and `studio-cafe-api-production`.
2. Fill in every `sync: false` value for each service (staging uses sandbox keys, production uses live keys). See ENVIRONMENTS.md.
3. **Settings > Custom domains:** `api-staging.studiocafe.com` and `api.studiocafe.com`. Add the CNAME records Render shows at your DNS provider.
4. **Settings > Deploy hook:** copy each service's URL into the matching GitHub environment as `RENDER_DEPLOY_HOOK_URL`.
5. Auto-deploy is off on purpose. GitHub Actions deploys after CI passes.

### 3. Vercel (website)

1. **Add New > Project** from this repository.
   - Root Directory: `restaurant-system`. Framework: Other. The root `vercel.json` sets the install command, build command and output. For a website-only project, set `VITE_API_URL` to the Render API and remove the `api/` function rewrites.
2. **Environment variables:**
   - Production: `APP_ENV=production`, `VITE_USE_MOCK_API=false`, `VITE_API_URL=https://api.studiocafe.com/api`, `VITE_SITE_URL=https://studiocafe.com`, `VITE_SENTRY_DSN`, `VITE_ANALYTICS_*`.
   - Preview: the same, with the staging URLs.
3. **Domains:**
   - `studiocafe.com` (plus `www` redirecting to it) for production.
   - `staging.studiocafe.com` assigned to the Preview environment / the `main` branch, or aliased by CI.
4. Turn off Vercel's automatic Git deployments for `main` (Settings > Git > Ignored Build Step: `exit 0`), so only CI deploys after the API is ready.
5. Create a token (Account > Tokens). Copy `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` from `.vercel/project.json` after `npx vercel link`, or from the project settings.
6. With the API on another domain, add it to `connect-src` in the root `vercel.json` CSP.

### 4. GitHub

1. **Settings > Environments:**
   - `staging`.
   - `production`, with **Required reviewers** (you). This is the manual approval.
2. In each environment:
   - **Secrets:** `DIRECT_URL`, `RENDER_DEPLOY_HOOK_URL`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT_WEB`.
   - **Variables:** `API_URL` (`https://api-staging.studiocafe.com` / `https://api.studiocafe.com`) and `WEB_URL`.
3. **Settings > Branches:** protect `main`. Require pull requests and the CI checks:
   - Lint, typecheck, unit tests
   - API tests
   - Build, Docker image, secret scan
   - Playwright
   - npm audit
4. Dependabot (`.github/dependabot.yml`) opens weekly update PRs. Turn on **Dependabot security updates** and **secret scanning** in Settings > Code security.

## Every change

1. **Open a pull request.** CI runs:
   - `npm run lint`, typecheck, and the shared and web unit tests.
   - API tests, plus every migration applied to a fresh Postgres 16 and a check that `schema.prisma` matches the migrations.
   - Both builds, the bundle secret scan and the CSP hash check.
   - The API Docker image build.
   - Playwright (mock gateway), with traces and screenshots uploaded on failure.
   - `npm audit` (high and critical, production dependencies).
2. **Merge to main.** `deploy.yml` runs CI again, then **staging**:
   1. `prisma migrate deploy` on the staging branch (before the new API version starts).
   2. The Render deploy hook. The new container also runs `migrate deploy` (a no-op now), then boots. Render only switches traffic once `/health` is OK.
   3. Waits for `/health` with `db: up`.
   4. Builds the site with `vercel build` (hidden source maps) and scans it for secrets.
   5. Creates a Sentry release (git commit), uploads the source maps, then deletes them from the bundle.
   6. `vercel deploy --prebuilt`.
   7. `scripts/smoke.ts` against staging.
3. **Approve production** in the Actions run. The same steps run against production.

**Migrations must be backward compatible:** the old API version keeps serving while the new migration runs. Add columns or tables first, deploy code that uses them, and remove old ones in a later release.

## Rolling back

- **API:** Render > the service > Deploys > pick the previous deploy > **Rollback**. Database migrations are not rolled back; that's why they are additive.
- **Website:** Vercel > Deployments > previous production deployment > **Promote to Production**.
- **Database:** Neon point-in-time restore to a new branch, then point `DATABASE_URL` at it, only for data loss.

## Running the production image locally

```sh
docker build -f apps/api/Dockerfile -t studio-cafe-api .
docker run --rm -p 4000:4000 --env-file apps/api/.env.production studio-cafe-api
curl http://localhost:4000/health
```

## Scaling past one API instance

- One instance needs no sticky sessions.
- For two or more:
  1. Run `npm install -w @studio-cafe/api @socket.io/redis-adapter redis` and commit the lockfile.
  2. Set `REDIS_URL` (for example Upstash or Render Key Value).
  3. Raise `numInstances`.
- Socket.IO events then go through Redis.
- The in-memory rate limits become per instance. That's acceptable, but move them to Redis if you need exact limits.

## Not done here (needs network or accounts)

- ESLint is not installed: the registry was unreachable when this was set up.
  - `npm run lint` runs the project's own checks (`scripts/lint.mjs`).
  - To add ESLint: `npm i -D eslint @eslint/js typescript-eslint eslint-plugin-react-hooks globals`, add an `eslint.config.js`, and append `&& eslint .` to the `lint` script.
- helmet is not installed for the same reason. `apps/api/src/middleware/security.ts` sets the same headers itself.
