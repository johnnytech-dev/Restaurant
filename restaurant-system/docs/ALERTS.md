# Alerts

What to alert on, where the signal comes from, and what to do first. Set these up in your uptime monitor
(for example Better Stack, UptimeRobot or Render's notifications), your log tool (Render logs, Better Stack,
Grafana Loki, Datadog) and Sentry.

**Signals the API gives you**

- `GET /health` returns `{ status, db, time }`. It answers 503 when the database is down.
- **Metric log lines:** one JSON line per business event, each with `"msg":"metric"` and a `name` field. The names are listed in the table below.
- **`GET /metrics`:** Prometheus text format, counters since the process started. It needs `Authorization: Bearer <METRICS_TOKEN>`, and answers 404 when `METRICS_TOKEN` is not set.
- **Sentry:** exceptions from the API and the website, tagged with the release (the git commit) and the environment.

| Metric name (log `name`, Prometheus `studio_cafe_<name>_total`) | Meaning |
| --- | --- |
| `order_created` | An order was placed (PENDING_PAYMENT). |
| `payment_succeeded` | A payment was verified as PAID with the provider. Has `method` and `confirm_seconds` (time from order to confirmation). |
| `payment_failed` | An online payment attempt ended FAILED. Has `method`. |
| `payment_verification_mismatch` | The provider said "successful", but the amount, currency or reference did not match. |
| `webhook_signature_failed` | A webhook arrived with a wrong signature or secret hash. |
| `webhook_processing_failed` | A genuine webhook could not be processed. The reconciliation job retries it. |
| `sms_sent`, `sms_failed`, `sms_blocked_budget` | The SMS outcome after retries. |
| `db_error` | A database error reached the error handler (Prisma or connection errors). |

Average time to confirm is the mean of `confirm_seconds` on `payment_succeeded`. `/metrics` also exposes `studio_cafe_confirm_seconds_sum` and `studio_cafe_confirm_seconds_count`.

## Rules

| Alert | Condition | Severity | First steps |
| --- | --- | --- | --- |
| **API down** | `GET https://api…/health` is not 200 for **2 minutes**, checked every 30–60 s from 2 or more regions | Page | Open the Render dashboard: did a deploy fail, or did the container crash? Read the logs for `migrations failed` or `Invalid environment variables`. If `db` is `down`, check Neon status and the compute (it may be suspended or over quota). Roll back in Render if a deploy caused it. |
| **Website down** | `GET https://<site>/` is not 200 for 2 minutes | Page | Vercel status and deployments; roll back to the previous deployment. |
| **Payment failure rate** | `payment_failed / (payment_succeeded + payment_failed)` above **20% over 15 minutes**, with at least 5 attempts | Page | Check Flutterwave status. Look for `GatewayError` and `PAYMENT_PROVIDER_ERROR` in the logs. Find out whether one method (card or MTN or Airtel) is failing or all of them. Check that keys were not rotated (HTTP 401 means a key was rejected). |
| **Payment verification mismatch** | any `payment_verification_mismatch` | Notify (same day) | Open the audit log entry: an amount or currency differed from the order. Check the payment in the Flutterwave dashboard and refund it if needed (Admin > Orders > Mark refunded). |
| **Webhook signature failures** | `webhook_signature_failed` more than **3 in 10 minutes** | Notify | The secret hash in the Flutterwave dashboard and `PAYMENT_WEBHOOK_SECRET` probably differ (often after a rotation), or someone is probing the endpoint. Payments still confirm through polling and reconciliation, only more slowly. |
| **Webhook processing failures** | `webhook_processing_failed` more than 5 in 15 minutes | Notify | Usually the provider's verify API is failing or the database is slow. Reconciliation catches up every 5 minutes. |
| **SMS failure rate** | `sms_failed / (sms_sent + sms_failed)` above **10% over 30 minutes**, with at least 10 texts | Notify | Check Africa's Talking: account balance, sender ID approval, status page. The error is in `sms_log.error`. Customers can still sign in by email. |
| **SMS budget** | admin audit entry `sms.budget_alert` (80% of `SMS_DAILY_LIMIT`) or any `sms_blocked_budget` | Notify | Look for abuse (many codes to many numbers from a few IPs), or raise `SMS_DAILY_LIMIT`. |
| **Database errors** | `db_error` more than **5 in 5 minutes**, or Sentry issues from `PrismaClient*` | Page | Check Neon: connections (use the pooled URL), storage, compute suspended, branch quota. Then check recent migrations. |
| **New error in production** | Sentry: a new issue in the `production` environment | Notify | Triage in Sentry. The release shows which deploy introduced it. |
| **Unpaid orders piling up** | Admin dashboard "Waiting for payment" above 10 for 30 minutes | Notify | Usually means payments are failing (see above), or the reconciliation job is not running (look for `reconciled payments` log lines). |

**Severity**
- **Page:** wake someone up during opening hours.
- **Notify:** a channel message or email, handled the same day.
