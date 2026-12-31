# Bills LilyPad: design

Status: **agreed** (2026-12-29). Step 1 is built: bills added by hand, what is due, and "Mark as paid".

Bills answers two questions: **what is due soon, and has it been paid?** and **what do we pay again and again, and what does it cost?** It is its own LilyPad (`lilypads/bills`), turned on per Space, for personal and business Spaces.

## What a person sees

One **Bills** page in the sidebar:

1. **Looks like a bill** (only when there is something): each suggestion shows the name, usual amount, how often and the last date, with **Add** and **Not a bill**. Nothing is a bill until someone adds it.
2. **Due soon:** the next 30 days, oldest first, each marked **Paid**, **Due** (with the date) or **Not seen yet** (the date has passed).
3. **All bills:** everything added, with the total per month and per year.

Also: **Add a bill** by hand, **Make this a bill** on a transaction, and a **Due soon** dashboard card.

A bill is a name, an amount, how often (weekly, every two weeks, monthly, every three months, yearly) and the next date. It can be edited, paused or removed. Viewers see bills; editors and owners change them.

## Report: bills over time

Under **Reports** and inside Bills. For the last 12 months (or a chosen year):

- What all bills came to each month, as a chart with the figures beside it.
- One row per bill: each month's amount, the total, and the change from the same month a year before, or from the first payment when there is less history.

It is worked out from the payments matched to each bill, so it needs no extra records, and it is how a price rise shows up.

## Home office: later, designed only as far as Bills needs

Household bills come first. The business side is designed with the other Business Manager work, not now. What is settled:

- **It is a report. No transaction is split or moved.**
- **It starts in the business Space.** On the tax report: "We have a home office", the office's and home's square feet, then pick a Space you have access to and tick the bills that serve the home. A business with an outside office or a food truck leaves it off.
- **It is its own section of the report,** not mixed into business expenses: each bill's total for the tax year, the percentage and the office share.
- **Only the ticked bills cross over:** name, payment dates and amounts, and the share. No account, balance or other transaction. Everyone who can see the business report sees them, and Pond says so when connecting.
- **A figure can be typed in for a tax year** in place of the payments, for a mortgage, where only part (such as the interest) may count.

**What a connected bill looks like in its own Space:** the same bill, with a label such as "Shared with Acme · home office" and **Stop sharing**. So nobody in the household is surprised by where it shows.

So the first version of Bills must give each bill a lasting id and be able to list its payments for any calendar year. Nothing else is built for this yet.

## Finding suggestions

Worked out when the page is opened, from the Space's transactions of the last two years. Plain rules, no AI.

- Money out only, posted only.
- The same payee (or, with no payee, the same description once numbers and dates are removed).
- At least three times at a regular gap; twice is enough for yearly.
- Stopped charges are not suggested (the next one is more than one gap overdue).
- Amounts within a quarter of each other count as a steady amount. Otherwise the bill is marked "amount varies" (utilities) and shows "about", using the middle of the last six. Irregular spending at one shop has no regular gap, so it isn't suggested.
- **Transfers are not suggested**, except payments into a loan account (mortgage, car). A credit card payment can be added by hand: its subscriptions are already counted from the card.

A bank connection often brings only a few months of history, so yearly bills usually have to be added by hand. CSV import of older statements helps.

## Paid or not

Worked out from transactions each time, so there is nothing to keep in step. A bill is **paid** when a transaction with its name appears from 7 days before the date to 7 days after (3 for weekly). A steady bill also needs an amount within a quarter of the usual one. One transaction pays one bill, once. Paying moves the next date on from the old date, so an early payment doesn't drift it.

"Not seen yet" is deliberately not "late": the bank may simply not have synced.

**Mark as paid** covers cash and accounts Pond doesn't see. It offers an optional **confirmation number** (up to 60 characters), which can be added or corrected later. Each bill has a **Payments** list of every date marked paid, with its number, so it can be found at audit time. A payment found by matching will need the same field.

## Data

- `lp_bills_bills`: `id`, `space_id`, `name`, `amount_cents` (positive), `amount_varies`, `every`, `next_date` (the oldest date not yet paid), `anchor_day` (so the 31st returns after February), `paused`, timestamps. `match_text` and an optional `account_id` come with paid matching.
- `lp_bills_dismissed`: `space_id`, `match_text`. "Not a bill" stays said.
- `lp_bills_marks`: `bill_id`, `due_date`, `amount_cents`, `paid_date`, `confirmation` (optional). Only the manual "Mark as paid". Only a bill's latest one can be undone.


Permissions: `transactions:read`, `accounts:read`, `spaces:read`. It reads through `ctx.core`, so no core tables and no core changes are expected. If the plugin API turns out to be short of something, that is proposed separately.

## Building it, in order

1. Bills added by hand, the page and due dates.
2. Paid matching, and the dashboard card.
3. Suggestions, and "Make this a bill".
4. The report over time.

## Left out of the first version

Price-change warnings (the report shows changes), the home office connection, "left after bills" for checking, income and paychecks, linking a bill to a budget, reminders (Pond has no notifications yet).

## Open

- For the home office, later: how Business Manager reads what Bills shares (LilyPads can't read each other today), whether a bill can have its own percentage (internet), and what else a home office claim needs.
- Whether credit card payments should be suggested too.
