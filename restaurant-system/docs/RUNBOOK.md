# Runbook

What to do when something goes wrong, step by step. Print this and keep it at the counter.

**First rule:** if customers can't order or pay properly, **pause ordering** (Admin > Settings > Pause ordering) and **switch to paper slips**. Then fix the problem calmly.

## Contacts and dashboards

Fill this in before launch.

| Who / what | Name / link | Phone / login |
| --- | --- | --- |
| Owner | | |
| Technical contact (developer) | | |
| Accountant | | |
| Website (Vercel) | https://vercel.com/dashboard | |
| API (Render) | https://dashboard.render.com | |
| Database (Neon) | https://console.neon.tech | |
| Payments (Flutterwave) | https://app.flutterwave.com | support@flutterwavego.com |
| SMS (Africa's Talking) | https://account.africastalking.com | |
| Errors (Sentry) | https://sentry.io | |
| Uptime monitor | | |
| Domain / DNS registrar | | |
| Internet provider (restaurant) | | |

**Health check:** `https://api.<domain>/health` should show `"status":"ok","db":"up"`.

## 1. Website down

**Signs:** the site doesn't load, or the uptime monitor alerts.

1. Open the site on your phone **on mobile data** (not the restaurant Wi-Fi). If it works there, the problem is the restaurant's internet: see section 4.
2. Open `https://api.<domain>/health`.
   - **The site is down but health is OK:** the problem is the website. Go to **Vercel > Deployments**. If the latest deployment failed or looks wrong, open the previous one and click **Promote to Production**.
   - **Health doesn't answer, or shows an error:** the problem is the API. Go to **Render > studio-cafe-api-production > Events / Logs**.
     - A deploy just happened: click **Rollback** on the previous deploy (see section 10).
     - `The API will not start in production…` with a list: an environment variable is wrong. Fix it in **Render > Environment**, and the service restarts.
     - `migrations failed`: don't try to fix the database yourself. Roll back and call the technical contact.
     - `db: down`: see section 5.
3. While it's down: pause ordering if you can (or put a sign up), and use paper slips.
4. When it's back: check the health page, place a test order, then resume ordering.

## 2. Payments failing

**Signs:** customers say payment doesn't work; Pilot health shows payment success below 95%; you get a "payment failure rate" alert.

1. Is it **one method** (only MTN, only cards) or **all**? Try a small payment yourself.
2. Check **Flutterwave status** (status.flutterwave.com) and the dashboard's **Transactions**.
3. In **Render > Logs**, search for `GatewayError` or `PAYMENT_PROVIDER_ERROR`.
   - **HTTP 401** means the keys were rejected: check `PAYMENT_SECRET_KEY` (rotated? a test key on live?).
4. While it's broken: tell customers to use **Pay at counter**, or pause ordering if counter payment isn't possible.
5. **Mobile money** "stuck waiting": the system checks pending payments again every 5 minutes. Nothing is lost if the customer did approve.

## 3. SMS not arriving

**Signs:** customers don't get sign-in codes or "order ready" texts; Pilot health shows failed SMS.

1. Check **Africa's Talking > SMS > Outbox / Delivery reports**, and the **balance**.
2. Has the sender ID been approved? Without approval, texts may be rejected.
3. Check the API logs for `sms failed` (the error is also in the database table `sms_log`).
4. **Daily budget:** `sms blocked by daily budget` means `SMS_DAILY_LIMIT` was reached. Raise it in Render if the traffic is real.
5. While it's broken: customers can still order **without signing in** (dine-in as a guest). Staff can sign in by email. The order screen updates without SMS.

## 4. Kitchen screen offline

**Signs:** a red **Offline** banner on the kitchen screen.

1. Keep cooking from the screen. It keeps the last orders, and taps are saved on the tablet.
2. Check the restaurant **Wi-Fi/router**: restart it if needed. Try the tablet on a phone hotspot.
3. **Over 5 minutes:** tap **Print all active** on the kitchen screen, **pause ordering** from another device on mobile data, and take new orders on **paper slips**.
4. When it's back: the tablet sends the saved taps. Read any "changed elsewhere" message and follow the screen. Resume ordering.
5. **Paper orders taken during the outage:** settle them at the counter as normal. Don't type them into the app afterwards.

## 5. Database slow or down

**Signs:** health shows `db: down`; pages are very slow; you get a "database errors" alert.

1. Open the **Neon console**:
   - Is the project **suspended**, or over its compute or storage quota?
   - Is there a Neon **status** incident?
2. Check that the API uses the **pooled** connection (`DATABASE_URL` contains `-pooler`).
3. A slow dashboard alone isn't urgent. Slow ordering is: pause ordering.
4. **If data looks wrong or missing:** don't change anything. Call the technical contact, and consider a point-in-time restore (section 9).

## 6. Wrong order or price complaint

1. Find the order: **Admin > Orders**, then search by number or phone.
2. The order shows **exactly what was ordered and the prices charged**. Those never change after ordering.
3. **The kitchen made a mistake:** remake it, or refund (ADMIN_GUIDE.md > "A refund request").
4. **The price on the menu was wrong:** fix it in **Admin > Menu** and decide whether to refund the difference.
5. Reply with SUPPORT_SCRIPTS.md.

## 7. Customer charged but no order

**Signs:** "Money left my account / MoMo but I have no order."

1. Ask for: the **time**, the **amount**, the **phone number or card last 4**, and any **reference** from their SMS or bank (it looks like `SC-8012-1`).
2. In the **Flutterwave dashboard > Transactions**, search by the reference or the phone number.
   - **Status successful:** search **Admin > Orders** for the order number in the reference (`SC-8012`).
     - **Order is there and confirmed:** it was fine. Tell the customer the order number.
     - **Order shows "Refund needed" or cancelled:** the money came after the order was cancelled. Refund it in Flutterwave, then click **Mark refunded**.
     - **No order at all:** refund in Flutterwave, then tell the technical contact (with the reference).
   - **Status failed or pending:** the customer wasn't charged. Pending mobile money usually clears or reverses within minutes; ask them to check again in 15 minutes.
3. Run the data check: `npm run integrity` (technical contact), or look at today's daily summary.

## 8. Staff account compromised

**Signs:** changes nobody made in **Latest changes**; a lost phone or tablet; a password shared.

1. **Admin > Staff:** click **Deactivate** for that person immediately. Their sessions stop at once.
2. Check **Latest changes** (the dashboard audit log) for prices, settings, refunds and staff changes made by that account. Undo anything wrong.
3. **Reset password** for the person, and give them the new temporary password privately. Reactivate them.
4. **If an admin account was used:** check Flutterwave refunds, and the payment keys page in Render.
5. **If you think server secrets leaked:** the technical contact rotates `JWT_SECRET`. That signs everyone out, which is fine.

## 9. Restoring from a Neon backup (point-in-time restore)

Only for real data loss or corruption, and with the technical contact.

1. **Pause ordering** so nothing new is written.
2. **Neon console > your project > Branches > Restore** (or "Create branch from a point in time"):
   - pick the time **just before** the problem;
   - restore to a **new branch** first (don't overwrite `main` yet).
3. Connect to the new branch (Neon SQL editor) and **check** it:
   - the latest orders before the problem are there;
   - menu prices are right;
   - staff accounts are there.
4. To switch the API to the restored branch, either:
   - set `DATABASE_URL` (pooled) and `DIRECT_URL` in **Render > Environment** to the new branch's connection strings (the API restarts); or
   - in Neon, use **Restore** on `main` to that point.
5. **After switching, verify:**
   - `https://api.<domain>/health` shows `db: up`;
   - **Admin > Orders** shows the expected recent orders;
   - place a test order and pay at the counter, check it reaches the kitchen screen, then complete it;
   - run the data check (`npm run integrity`).
6. Orders placed **after** the restore point are not in the restored data. Use Flutterwave transactions and paper slips to reconcile them.
7. Resume ordering.

## 10. Rolling back a bad deploy

1. **API:** **Render > the service > Deploys**, then the previous good deploy, then **Rollback**. Wait until `/health` is OK.
2. **Website:** **Vercel > Deployments**, then the previous production deployment, then **Promote to Production**.
3. **Database migrations are not rolled back.** They only add things, so the old version still works with the new database.
4. Tell the technical contact which version you rolled back, and why.

## Data-check problems in the daily summary

| Problem | What it means | What to do |
| --- | --- | --- |
| total_mismatch | An order's total doesn't add up | Tell the technical contact (shouldn't happen) |
| paid_not_confirmed | Money arrived but the order wasn't confirmed | Section 7: refund or contact the customer |
| stuck_pending | An order is still waiting for payment long after its deadline | Usually fixes itself within minutes; if not, tell the technical contact |
| completed_no_payment | A completed order has no payment record | Ask the counter how it was paid |
| completed_unpaid | Completed, but still "pay at counter" | If the money was taken: **Mark as paid** in Orders |
| duplicate_payment | An order was paid twice | Refund the second payment, then **Mark refunded** |
