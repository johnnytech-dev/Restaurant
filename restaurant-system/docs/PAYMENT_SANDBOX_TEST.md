# Payment and SMS sandbox test (manual)

Run these checks on a **test** setup before switching anything to live. No real money moves. Test card numbers and behaviour come from Flutterwave's testing page (developer.flutterwave.com/docs/testing, read 2026-12-04). Check that page again before you test, in case they have changed.

## 1. Set up

1. In the Flutterwave dashboard, switch to **Test mode**. Then open **Settings > API keys** and copy the test public key and the test secret key. Test keys contain `_TEST`.
2. Open **Settings > Webhooks**:
   - **URL:** `https://<your-api-host>/api/payments/webhook`
   - **Secret hash:** a long random value. Use the same value for `PAYMENT_WEBHOOK_SECRET` below.
   - Turn on webhook retries.
3. In Africa's Talking, open the **sandbox** app and create an API key. The username is always `sandbox`.
4. In `.env` at the repo root:

   ```
   PAYMENT_GATEWAY=flutterwave
   PAYMENT_ENV=sandbox
   PAYMENT_PUBLIC_KEY="FLWPUBK_TEST-..."
   PAYMENT_SECRET_KEY="FLWSECK_TEST-..."
   PAYMENT_BASE_URL=https://api.flutterwave.com/v3
   PAYMENT_WEBHOOK_SECRET="<the secret hash from step 2>"
   SMS_PROVIDER=africastalking
   SMS_USERNAME=sandbox
   SMS_API_KEY="<sandbox API key>"
   WEB_ORIGIN=https://<your-site-host>
   ```

5. In **Admin > Restaurant Settings > Contact**, set the **Contact email**. Flutterwave requires an email for every payment, and guests don't have one, so their payments use the restaurant's address.
6. Restart the API. The log line `payments` should show `gateway: flutterwave, mode: sandbox`. The admin area should show the black **TEST MODE** ribbon.

Webhooks need the API to be reachable from the internet. On a laptop you can skip webhooks: the payment page polls every 2 seconds, and the job that runs every 5 minutes still confirms payments. Both ask Flutterwave directly.

## 2. Card (hosted checkout)

For each card: place a dine-in order, choose **Card**, then tap **Pay now**. You land on Flutterwave's checkout page, which shows the amount in UGX.

| Card | Expiry | CVV | PIN / OTP | Expected result |
| --- | --- | --- | --- | --- |
| Mastercard 5531 8866 5214 2950 | 09/32 | 564 | PIN 3310, OTP 12345 | Paid. You return to `/orders/<id>` and see "Confirming your payment…", then the order is **Confirmed**. Admin shows Card, Mastercard •••• 2950, and reference `SC-<number>-1`. |
| Visa 4187 4274 1556 4246 | 09/32 | 828 | OTP 12345 (3-D Secure) | Same as above, with Visa •••• 4246. |
| Mastercard 5258 5859 2266 6506 | 09/31 | 883 | PIN 3310, OTP 12345 | Declined: insufficient funds. The order stays unpaid and the diner can try again; the next attempt is `SC-<number>-2`. |
| Mastercard 5143 0105 2233 9965 | 08/32 | 276 | none | Declined: "Do not honour". |
| Mastercard 5399 8346 9789 4723 | 09/31 | 883 | PIN 3310 | Declined: incorrect PIN. |

Also check:

- **Closing the checkout page:** close it without paying. The order stays "waiting for payment". The diner can tap **Pay now** again, which creates a new attempt. If nobody pays, the order is cancelled after the payment timeout.
- **No card data on our side:** in the browser's network tab, the only request to our API is `{"provider":"CARD","checkout":"hosted"}`.

## 3. MTN and Airtel Uganda (mobile money)

According to Flutterwave's docs, Uganda mobile money in test mode is **approved automatically after a few seconds**, and the charge returns a confirmation page link. Their docs list no Uganda test numbers for a decline.

1. Place an order and choose **Mobile money**, then **MTN**, then a number such as `0772 123 456`. Tap **Pay now**.
   - **Expected:** the 2-minute countdown and the "Open the approval page" link appear. Within a few seconds the order is **Confirmed**. Admin shows MTN, •••• 3456, `SC-<number>-1`.
2. Repeat with **Airtel** and `0701 234 567`. Expect the same result.
3. Choose **MTN** with an Airtel number (`0701 234 567`).
   - **Expected:** "That number isn't on MTN Mobile Money…" before anything is sent to Flutterwave.
4. Tap **Cancel** on the countdown straight away.
   - **Expected:** the screen returns to the payment methods. If the sandbox approves anyway, the webhook (or the 5-minute job) checks with Flutterwave and confirms the order. A payment that went through is never lost.
5. **If an approval never arrives:** after 2 minutes the screen says "We didn't get an approval in time." Pending payments older than 3 minutes are checked against Flutterwave by the job, which runs every 5 minutes.

**To confirm on a real phone before going live:** whether MTN/Airtel send a push prompt to the phone or the diner must open the approval page, and which `phone_number` format Flutterwave expects (we send `256772123456`).

## 4. Webhooks

In the Flutterwave dashboard (Webhooks > logs), each delivery should show **HTTP 200**.

- **Wrong secret:** change the secret hash in the dashboard and pay again.
  - **Expected:** our API answers **401** and the log says `webhook rejected: bad signature`. Payments still confirm by polling.
  - Put the secret hash back afterwards.
- **Duplicates:** use "Resend" on a delivered webhook.
  - **Expected:** HTTP 200 with `"duplicate": true`, and the order changes only once.

## 5. SMS (Africa's Talking sandbox)

Open the sandbox **simulator** in the Africa's Talking dashboard and add a phone number such as `+256772123456`.

1. Sign in by phone with that number.
   - **Expected:** the simulator receives "Studio Cafe code: 123456. Expires in 5 min. Never share this code."
   - `sms_log` has a row with status `SENT`, `to_masked` = `•••• 3456`, template `OTP`. The row holds no code.
2. Pay for an order.
   - **Expected:** an "order is confirmed" text. When the kitchen marks it ready, an "order is ready" text.
3. Set `SMS_API_KEY` to a wrong value, restart, and request a code.
   - **Expected:** "We couldn't send the code. Try again or use email sign-in."
   - `sms_log` has a row with status `FAILED` and the error.
4. **Please confirm and tell us:** the JSON the sandbox returns, especially `SMSMessageData.Recipients[0].statusCode` and `messageId`. Our parser follows Africa's Talking's SDKs and treats HTTP 201 as accepted. Their documentation site could not be read automatically.

## 6. Before going live

- Flutterwave: account fully verified (KYC/business documents), and UGX collections plus MTN/Airtel Uganda enabled on the account.
- Create the live keys and a live webhook with a new secret hash. Set `PAYMENT_ENV=live`. The API refuses to start in production if a key is missing or still a test key.
- Africa's Talking: a live app with credit, and the sender ID `StudioCafe` **approved** (see the README).
- Do one small real payment with each method, then refund it in the Flutterwave dashboard and mark it refunded in **Admin > Orders**. Refunds are record-only in the app for now.
