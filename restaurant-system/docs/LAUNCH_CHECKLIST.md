# Launch checklist

Work through this list top to bottom. Tick each box only when it is **done and checked**, not when it's "nearly there". If a box can't be ticked, the pilot waits.

Owner: ______________________  Pilot start date: ____________

## 1. Before the pilot

### Accounts and money

- [ ] **Flutterwave account is live and verified**: business documents approved, UGX collections, MTN and Airtel Uganda turned on.
- [ ] **Africa's Talking live app** with credit loaded, and the sender ID **StudioCafe approved**. Send one test text to your own phone and check the sender name.
- [ ] **Live keys** are set on the production API: `PAYMENT_ENV=live`, `PAYMENT_*`, `SMS_*`. The admin no longer shows the **TEST MODE** ribbon.
- [ ] **One real payment with every method**, a small amount (for example UGX 1,000), on a real phone:
  - [ ] Card (Visa or Mastercard).
  - [ ] MTN Mobile Money.
  - [ ] Airtel Money.
  - [ ] Pay at counter (staff marks it paid in Admin > Orders).
  - [ ] Each one shows as **Paid** in Admin > Orders, and the order reached the kitchen screen.
  - [ ] Each one was **refunded** in the Flutterwave dashboard and marked **Refunded** in Admin > Orders (or reconciled in the books).
- [ ] **Webhook delivery** shows HTTP 200 in Flutterwave (Settings > Webhooks > logs).

### Website

- [ ] The **domain** opens the site over **https** (padlock), and `www` redirects to it.
- [ ] `https://api.<domain>/health` shows `"db":"up"`.
- [ ] **Real photos** of every dish are uploaded (Admin > Menu), with nothing blurry or missing.
- [ ] **Prices** are checked against the paper menu, line by line.
- [ ] **Tax** (rate, and whether prices include it) is confirmed **in writing by the accountant** and set in Admin > Settings.
- [ ] **Service and delivery fees** are confirmed.
- [ ] **Allergens** for every dish are confirmed by the **head chef** (Admin > Menu > each dish).
- [ ] **Opening hours** and the time zone (Africa/Kampala) are correct in Admin > Settings.
- [ ] **Legal pages** (Terms, Privacy, Refunds) have been read and approved by the owner (and a lawyer if possible).
- [ ] **Contact page:** the phone, WhatsApp and email work; send yourself a test message.

### People

- [ ] **Staff accounts** exist for everyone (Admin > Staff), with the right role (Kitchen, Rider, Admin).
- [ ] Every staff member has **signed in once** and set their own password.
- [ ] **No shared passwords.** Leavers are deactivated the same day.
- [ ] Kitchen staff have **read STAFF_GUIDE_KITCHEN.md** and practised on staging: accept, ready, complete, recall, sold out, print.
- [ ] Counter staff and riders have **read STAFF_GUIDE_COUNTER_AND_RIDER.md**.
- [ ] Two people know how to **pause ordering** (Admin > Settings > Pause ordering).

### Tables and QR codes

- [ ] The **QR codes** are printed (Admin > QR codes) for the pilot tables, laminated or framed, and stuck down.
- [ ] Each QR code has been **scanned on two phones** (one Android, one iPhone), and opens the menu with the right table number.

### Safety nets

- [ ] **Backups:** Neon point-in-time restore is on, and you know the retention period (Neon console > Project > Settings).
- [ ] **Alerts tested** (see ALERTS.md):
  - [ ] Stop the staging API for 3 minutes and check that the uptime monitor alerts you.
  - [ ] A test error shows up in Sentry.
  - [ ] The daily summary email or SMS arrives at closing time + 15 minutes (`OWNER_EMAIL` / `OWNER_PHONE`).
- [ ] **Paper fallback is ready:**
  - [ ] 100 printed **paper order slips** (docs/PAPER_ORDER_SLIP.html) at the counter and in the kitchen, with pens.
  - [ ] A printed **price list**.
  - [ ] The **kitchen quick card** (in STAFF_GUIDE_KITCHEN.md) is posted on the wall.
- [ ] The **kitchen tablet** is charged, on a stand, with sound on, and set to never sleep. The **ticket printer** has paper.
- [ ] **RUNBOOK.md** is printed, and the contact list at its top is filled in.
- [ ] **Pilot settings** (Admin > Settings > Pilot) are set:
  - [ ] Pilot mode on.
  - [ ] Pilot tables entered.
  - [ ] Most active orders at once set (start with 10–15).
  - [ ] Delivery off for week 1, unless you have planned for it.

## 2. Launch day

- [ ] **One hour before opening:**
  - [ ] Open `https://api.<domain>/health` (`db: up`) and the site.
  - [ ] Place one order at a pilot table and pay at the counter.
  - [ ] Check that it appears on the kitchen screen, then complete it.
- [ ] Check that the kitchen screen shows **Live** (green).
- [ ] The admin dashboard **Pilot health** card shows numbers, and ordering is not paused.
- [ ] Brief the team (10 minutes):
  - [ ] Who watches the kitchen screen.
  - [ ] Who handles pay at counter.
  - [ ] What to do when something looks wrong: pause ordering, then switch to paper.
- [ ] **During service:** someone glances at Admin > Dashboard every 30 minutes (payment success, orders waiting over 15 minutes).
- [ ] Ask the first customers how it went, and log their answers as feedback.
- [ ] **After closing:**
  - [ ] Read the daily summary.
  - [ ] Answer any feedback (Admin > Messages).
  - [ ] Write down 3 things to fix.

## 3. After the first week

- [ ] Compare the week with the targets in PILOT_PLAN.md: payment success, prep time, lost orders, rating.
- [ ] Read **all feedback** (Admin > Messages, "Pilot feedback").
- [ ] Review every **refund**, every **payment that needed checking** and every **data-integrity problem** in the daily summaries.
- [ ] Count how often you **paused ordering**, and why.
- [ ] Check the **SMS spend** against `SMS_DAILY_LIMIT`.
- [ ] Decide the changes for week 2 (more tables, longer hours, delivery) and write them down.
- [ ] Keep the staff guides up to date with anything the team learned.
