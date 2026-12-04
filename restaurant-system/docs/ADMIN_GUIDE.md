# Admin guide

For the owner and managers. Sign in with your admin email, and open **Admin** (the dashboard) from the menu or at `/admin`.

## The dashboard

**Pilot health** (top) shows today's numbers:

| Number | What it means | Look closer when |
| --- | --- | --- |
| Orders today | Orders placed and paid (or pay at counter) today | — |
| Payment success | Paid ÷ all finished online payment attempts | below 95% |
| Confirmed to ready | Average minutes from "order in" to "ready" | above your target |
| Waiting over 15 min | Orders accepted or new for more than 15 minutes, right now | above 0 |
| Failed SMS today | Texts that couldn't be sent after 3 tries | above 0 |
| Open feedback | Feedback messages not yet marked handled | — |

The badges next to the title show **Pilot mode** (with active orders against the limit) and **Ordering paused**.

Below that:

- **Sales charts and top dishes:** use the date range at the top.
- **Needs attention:** orders waiting for payment, orders preparing for a long time, open staff calls, new messages. Click a line to open it.
- **Latest changes:** who changed prices, settings or staff, and when.

## Pause ordering (emergencies)

Use it for a power or internet failure, a kitchen problem, or a rush that empties the stock.

1. Go to **Settings**. **Pause ordering** is at the top.
2. Write the **reason** customers will see, for example "Power cut in the kitchen".
3. Choose **Expected back** (about 15 minutes, 30 minutes, 1 hour, 2 hours, or don't say).
4. Tap **Pause ordering now**.
   - New orders stop at once.
   - Customers see the reason and the time.
   - Orders already placed carry on as normal: cook, serve and complete them.
5. When you're ready, tap **Resume ordering**.

## Pilot settings

**Settings > Pilot (early access):**

- **Pilot mode:** shows the early-access banner (with a "Give feedback" link) and turns on the rules below.
- **Most active orders at once:** when this many orders are open (new, preparing or ready), new customers are asked to try again in a few minutes, and the kitchen is alerted.
- **Dine-in tables in the pilot:** for example `1, 2, 3, 4`. Other tables are asked to order at the counter. Leave it empty for all tables.
- **Banner text:** the message customers see.

To stop delivery, switch off delivery in **Settings > Ordering**. Tap **Save settings** at the bottom of the page.

## Edit the menu and prices

1. Go to **Menu**. Search, or filter by category.
2. Click a dish, then **Edit**.
3. Change the name, description, price (UGX), category, prep time, allergens or options (sizes and extras).
4. **Save changes.** If the price changed, a summary shows old → new; confirm with **Change price**.

New orders use the new price immediately. **Orders already placed and old receipts never change.**

**Archive** a dish to hide it for good; it stays in the history.

## Availability (sold out)

- **For today:** the kitchen uses **Sold-out items** on the kitchen screen.
- **From the admin:** go to **Menu** and switch **Available** off or on for the dish.

## Photos

1. In the dish editor, click the photo area.
2. Choose a photo (JPG, PNG or WebP, up to the size shown), then crop it.
3. Save. Good photos are bright and taken from slightly above, on a plain background.

## Staff accounts

1. Go to **Staff**, then **Add staff**.
2. Enter the name, work email and role:
   - **Kitchen:** the kitchen screen.
   - **Rider:** deliveries.
   - **Admin:** everything.
3. A **temporary password** is shown **once**. Give it to the person privately. They must choose their own at first sign-in.
4. **Forgotten password:** open the person, then **Reset password**. You get a new temporary password.
5. **Someone leaves:** click **Deactivate** the same day. Their sessions stop working at once.

After 5 wrong passwords in 15 minutes, an account is locked for 15 minutes. The audit log shows it.

## Export orders

1. Go to **Orders**. Filter by status, type, payment or dates.
2. Click **Export CSV**. The file opens in Excel or Google Sheets, with amounts in UGX and a Currency column.

## A refund request

1. Find the order in **Orders**: search by order number or phone number.
2. Check what happened (the timeline, payments, notes). Use SUPPORT_SCRIPTS.md to reply to the customer.
3. **Refund the money first:**
   - **Card or mobile money:** in the Flutterwave dashboard (Transactions → find the reference, for example `SC-8012-1` → Refund).
   - **Cash:** at the counter.
4. Back in **Orders**, on that payment, click **Mark refunded** and write the reason, for example "Wrong dish, refunded in Flutterwave".
5. Orders flagged **"Refund needed"** (paid twice, paid after cancelling, amount didn't match) appear with a red note. Handle them the same way.

The app records refunds; it doesn't send money back by itself yet.

## Contact messages and feedback

1. Go to **Messages**. New messages appear first.
   - Messages tagged **Pilot feedback** come from the "Give feedback" links, sometimes with an order number.
   - Feedback may have no phone number.
2. Call or reply. For ready-made answers, see SUPPORT_SCRIPTS.md.
3. Click **Mark as handled** when it's done.

## Daily summary

Every day at closing time + 15 minutes, the owner gets an email (`OWNER_EMAIL`) and/or an SMS (`OWNER_PHONE`) with:

- orders and sales;
- payment failures;
- average prep time;
- sold-out dishes;
- top 3 dishes;
- a **data check**.

If the data check lists problems, open each order in **Orders**. RUNBOOK.md explains each kind of problem.
