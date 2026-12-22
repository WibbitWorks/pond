# Future ideas (not in v1)

A parking lot so good ideas aren't lost and v1 stays small ("Anything complicated stays out of v1": `scope-v1.md`). Add to it freely; nothing here is promised. Before building any of it, check it against the simplicity principle in `personal-finance-pad.md`.

## Bills (a LilyPad, v2)

Wanted: it would help managing real finances, and the owner has more ideas for it than fit in v1. Kept out of the Personal Finance pad so that pad stays simple, and because it deserves its own design. It fits the plugin model well as its own LilyPad.

Starting point (to be extended with the owner's ideas):
- **Detect recurring charges** from transaction history: same payee or similar text, similar amount, regular spacing (weekly, monthly, yearly).
- **Upcoming bills:** what is likely due in the next 30 days, with expected amounts; flag a bill that is missing or changed in amount.
- **Subscriptions list:** everything that recurs, with a yearly total.
- Link a bill to a category and show it against the budget.
- Notifications ("rent is due in 3 days") would need notification infrastructure that core doesn't have yet.

Open questions: how a person confirms or corrects a detected bill; paid-ness tracking (matched to a posted transaction); manual bills that haven't appeared in history yet; handling variable amounts (utilities).

_Owner ideas to add here:_ (none recorded yet)

## Reimbursables (v2)

Splits already have `reimbursable` and `reimbursed_at`, and rules can mark a split reimbursable, but no screen uses them. Deferred on purpose: the owner wants to understand the need better before designing it. Questions to answer first: who owes the money (an employer, a person, an insurer)? How is repayment recorded (matched to an incoming transaction, or marked by hand)? Should it affect reports (net of reimbursement)? Does it belong in core or a LilyPad?

## CRM (a LilyPad)

Requested by the primary user. Contacts, companies, notes and follow-ups, mainly for the business Space. It needs no financial permissions at all (see "Pads that aren't about money" in `lilypad-host-design.md`), so it is a good second pad to prove the platform handles non-financial pads. Needs `ctx.files` for attachments (M6) and likely field encryption for personal details. To refine with the requester before building.

## Personal Finance pad follow-ups
- **Several goals sharing one account** (each gets a portion of the balance). v1 goals follow a whole account or hand-added money.
- **Budgets on parent categories** that roll up their children.
- **Edit a goal's name, target or date in the UI** (the route exists; v1 screens only create and delete).
- **Pad UI helpers in the SDK** (money box, money amount, dialogs) so pads stop copying web components; also lets the pad follow the Space's currency instead of assuming USD.

## Starter categories per type of business
v1 gives every new business Space the same list of plain category names with no tax lines (`business-pad-design.md`). Later, Pond could ask the business type when the Space is created and offer a list that fits (a nonprofit has donations and grants, for example). Pre-filled tax lines for each tax form are a further step, and would need checking against the forms every year.

## Business Manager follow-ups
- **Attach receipts to transactions**, not just keep them in Documents.
- **1099 totals for contractors** (needs payments linked to people).
- **Payroll**: only if there is real demand; it is a large, regulated area.
- **Tax line presets per tax form** (see "Starter categories per type of business").

## Reports
- **Export** a core report as CSV.
- **Account detail page** with its balance history and transactions (and the LilyPad account panel).
- **All Spaces together**, such as one household net worth.
- **Currency conversion** (v1 leaves other currencies out).
- **Click a category** in a report to see its transactions.

## Startup passphrase (locking the master key)
Not in v1 (decided 2026-11-25). The idea: wrap the master key with a key made from a passphrase (Argon2id). After each start Pond stays locked, allowing nothing but unlocking, until an admin enters it. This needs its own design first:
- After any restart, including a power cut, there is **no bank sync and no scheduled backup** until someone unlocks it, so people need a clear way to find out it is locked.
- It protects the encrypted fields and files only. Accounts and transactions in the database aren't encrypted, so protecting a stolen drive fully needs disk encryption (see the Pi image).
- Decide what happens with a forgotten passphrase, and how backup, restore (including onto a new install), safety copies and the password reset command work with a wrapped key.

## Pond website
A public website that explains what Pond is and what it does. It should include **recommended Raspberry Pi specs**:
- Recommend an **external SSD instead of an SD card**: SD cards can become unreliable, and Pond writes to its database continuously.
- Start from "Reference hardware" in `scope-v1.md` (Raspberry Pi 4 with 4 GB or newer, 64-bit OS, SSD over USB), and check it against real measurements on a Pi (for example the memory a backup needs, see `backup-design.md`) before publishing.
- Say that a good drive doesn't replace backups kept somewhere else.

## Connecting SimpleFIN from your own sign-in

Today only an administrator links a SimpleFIN account, so a spouse's token goes to an admin, who sees her account names and types in Settings (not balances or transactions, which stay in their Spaces). Letting each person link their own SimpleFIN account from their own sign-in would need new permission rules for who may see and assign those accounts. Decision 11 in `simplefin-setup-design.md`.

## Authenticator codes that can't be reused
A TOTP code can be used again within its window (about 90 seconds). Fixing it means storing the last accepted code step per person, which is a schema change (migration, fixture and test). Revisit if Pond is ever exposed beyond the home network. See `security.md`.

## Asking for a new password at first sign-in
An account an administrator creates keeps the administrator's password until the person changes it. Forcing a change would need a flag on the account and a screen. See `security.md`.

## A simpler way to back up off-site
Online backups through rclone were removed because setting them up asked too much of a home user (`simple-setup-design.md`). What's lost is automatic off-site backup. Only worth revisiting if someone can turn it on without a terminal or a pasted setup. Not planned.

## Restore from a backup already in the backup folder
Today restore only takes an uploaded file (`backup-restore.md`), even when the backup sits on the drive plugged into Pond. Someone has to copy it to their computer first, and a drive formatted as ext4 can't be read by most Macs or Windows computers. Wanted (noticed in the Pi trial): on the Restore card, also offer a list of the backups in the backup folder, newest first. It needs the same checks, passphrase and password re-check as an upload, and must accept only files Pond lists there, never a typed path. The first-run screen needs its own decision, since it works with no account and a list would show anyone on the network what backups exist.

## A clearer CSV import screen
Both noticed in the Pi trial, importing 5,000 rows:
- **Show progress.** While saving, the Import button only spins. A bar with plain words ("Importing 5,000 transactions…") would show Pond is still working. A true percentage is more work: the server saves all rows in one step (`security-review.md`, C3), so it has nothing to report along the way.
- **Keep the Import button in view.** It sits below the preview rows, so you have to scroll to the bottom to reach it. Pin the buttons to the bottom of the dialog and scroll only the rows.

- **Import straight from the sample.** The sample already shows that the columns are read correctly and Pond has checked every row, so offer "Import N rows" there instead of "Review rows". Looking through the rows would need to stay possible, for skipping some or including duplicates.

## Get the certificate from Pond itself
Noticed in the Pi trial: trusting the certificate on a phone means copying a file off the Pi with `scp` and sending it on, which a household member won't do. Offer the public certificate as a download from Pond's address, with the steps for that device. Care needed: the download happens before the device trusts Pond, so someone on the network could swap the file; show how to compare its fingerprint with the Pi's. Serve only the public certificate, never the folder that holds its private key.

## Fill in the time zone for the person installing
`America/Chicago` mistyped as `American/Chicago` now stops Pond with one plain line in the log, but it still restarts over and over until fixed. The install guide could fill `POND_TIMEZONE` from `timedatectl show -p Timezone --value` instead of having it typed, and `docker compose config -q` can't catch it.

## Backups in their own area
Noticed in the Pi trial: give backups their own place in the sidebar instead of a section inside Settings. Making, checking and restoring backups is something a person returns to, and its warnings would be easier to find.

## Make rules from a transaction
Noticed by the owner while using Pond: while looking at a transaction, offer "Make a rule from this", with the payee and other details already filled in, instead of building the rule from scratch on the Rules page.

## Show where a transaction was moved to
Noticed by the owner: when a rule or a split sends part of a transaction to another Space, the Space it came from shows nothing to say so. Show a link on the original transaction ("Moved to Business, Anthropic subscription") for anyone who may see it, and keep the other Space's name and details hidden from those who may not (`data-model.md`, cross-Space privacy).

## Pick the account when splitting into another Space
Noticed by the owner: an Anthropic subscription is paid from a personal account, and a rule moves it to the business Space because it's really a business expense. The payment correctly stays on the personal account where the money left, but the business side has no account to belong to. When part of a transaction goes to another Space, let the person pick which account in that Space it is added to (and let a rule do the same). Check first how the business side should read in reports, so the same money isn't counted twice. This note was written from a short description, so confirm what the business Space should show before building it.

## Rules for one account or for all
Noticed by the owner: a rule should be able to apply to one chosen account or to every account. The same payee can mean different things on different accounts, such as a subscription paid from a personal card that a rule sends to the business Space. Offer "All accounts" as the plain default, with a way to pick one account (or a few) when needed. Keep it simple by default: someone who never picks an account gets today's behavior.

## "And" and "or" in a rule's conditions
Noticed by the owner: a rule's conditions should be able to say "and" or "or", such as payee contains A or B, or payee contains A and the amount is over a limit. Keep it simple by default: a rule with one condition, or conditions that all must match, works as it does today, and "or" is something a person adds only when they need it.

## Linking a transfer sets the category to Transfer
Noticed by the owner: when two transactions are linked as a transfer, their category should change to Transfer by itself, so nobody has to do it by hand and transfers stay out of spending reports. Decide what happens when someone unlinks them (put back the earlier category, or leave it) and when a category was set on purpose.

## Category box: search, alphabetical order, and Money In or Out
Noticed by the owner while picking a category:
- **Typing should search.** Today typing selects the first item in the list. It should narrow the list to categories that match what was typed.
- **Alphabetical order.** The list isn't in alphabetical order.
- **Only categories that fit the transaction.** The list isn't limited to Money In or Money Out, so an expense can be given the category Paycheck. Categories already have a kind (income, expense or transfer, in `data-model.md`), so the picker can use it: money out of an account offers expense categories, money in offers income ones, and Transfer stays available for both. Don't make it strict: a refund is money in under an expense category (reports rely on that, so a refund lowers spending), so expense categories must stay available for money in. Decide whether income categories should be hidden for money out only, and what to do with a split that changes direction.

## Net worth: leave out archived accounts that are empty
Noticed by the owner: the "Accounts counted" list on the net worth report shows accounts that were archived and have no balance ("No balance yet"). You're right that they only add clutter, and `data-model.md` already says an archived account counts only until the day it was archived. Hide an archived account from that list when it has no balance (and never counted toward net worth). Keep one that has history, since it still explains earlier months, perhaps in a collapsed "Archived accounts" part.

## Delete an account that has nothing in it
Noticed by the owner: after setting up accounts by hand and then connecting SimpleFIN, Pond made new accounts instead of letting the person attach the bank's accounts to the ones they'd made. The only way to tidy up was to archive the empty ones, which still leave traces in lists. Two ideas, the first being more important:
- **Attach a bank account to an existing one.** When a bank connection finds accounts, let the person match each to an account they already have (or make a new one), instead of always making new ones. This avoids the mess at the start.
- **Delete an account that has no transactions or balances.** A soft delete, like archiving but out of every list, and allowed only when nothing would be lost (no transactions, splits or balance history), as Spaces already work in `data-model.md`. Keep it in the audit log. An account with history can still only be archived.

## Transfers inflating cash flow
Noticed by the owner: the cash flow report shows about 42,000 in and 58,000 out, and money moved between the person's own accounts should cancel out and not appear in either.

What the code does today (`apps/server/src/reports/service.ts`, the `sumSplits` query): it leaves out transactions that are linked as a transfer and splits in a Transfer-kind category. So money moved between accounts is counted only when it is neither linked nor categorized as a transfer. Likely causes, to check against the owner's data:
- Transfers nobody has linked. Pond doesn't link them by itself, and the two sides arrive on different days or in different amounts (a card payment, say).
- Money sent to an account in another Space, or to an account Pond doesn't track, which has no other side to link to.
- A transfer given a spending or income category, not Transfer.

Say so on the report. Noticed by the owner looking at the totals (about $42,900 in, $58,000 out, a difference of -$15,130 over the months shown): a number like that alarms people. Add one plain line under the totals, such as "Money moved between your own accounts isn't counted here, but only if it's linked as a transfer or categorized as Transfer. Unlinked transfers show up as money in and out." with a link to where transfers are linked.

Ideas: show on the report how much was left out as transfers, and how many transactions look like unlinked transfers (the same amount going out of one account and into another within a few days), with one tap to link them. See also "Linking a transfer sets the category to Transfer". First step when building: reproduce with the owner's numbers and find which of the three it is.

## Connect a person's own assistant app (much later, low priority)
Raised by the owner so the thought isn't lost: let a person connect an AI-powered assistant app they already use, such as Claude Duet or Muse (named by the owner; check what each can connect to before designing anything) to Pond, so it can help them manage things, such as warning about upcoming bills or a cash flow problem before it happens. This is a different thing from the built-in AI Assistant listed under "Later" in `scope-v1.md`, which uses the person's own API key inside Pond. Here the person's agent would come to Pond.

The owner remembers talking about letting people hook up their agents and thinks this shouldn't be hard. To discuss before any design. Questions for then:
- What the agent may read (read-only first: upcoming bills, balances, cash flow) and whether it can ever change anything.
- How it signs in without a password, and how a person turns it off. It would be one more user-like identity, so it must go through the same permission checks and Space roles as everyone else (CLAUDE.md rule 5), and every use shows in the audit log.
- Keeping secrets out: never bank connection addresses, keys, SSNs or EINs (rule 7). Pond runs at home, so reaching it from outside the house is its own problem (see "Tailscale" in `scope-v1.md`).
- Whether bills and "upcoming" need to exist in Pond first. Recurring items and a cash flow forecast are already in "Other ideas".

## Find and link transfers automatically
Raised by the owner: link the two sides of a transfer without doing each by hand. Banks don't help much: a SimpleFIN transaction ID only identifies it within its own account, so the two sides share no ID.

- **Run it** after each bank sync and CSV import, and from a "Find transfers" button.
- **A possible pair** is two different accounts in the same currency, exactly opposite amounts, and dates within a few days. The owner says their transfers usually have the word "Transfer" in the description, which is a strong clue.
- **Link by itself only when sure:** exactly one possible match on each side, and a description that looks like a transfer. Suggest the rest, and never guess between two matches.
- **Show the result**, such as "Linked 14. 3 need your choice", list those so the person can pick, and let any link be undone.
- **Set the category to Transfer** on both sides of every pair it links (see "Linking a transfer sets the category to Transfer").
- **A side with "Transfer" in it but no match** (money sent to an account Pond doesn't have) should also get the Transfer category, or be offered it. It would then be left out of cash flow, so show these to the person, since a payment to someone else can also say "Transfer".
- Remember pairs the person unlinked, so the next run doesn't link them again. This likely needs a small database change; the links already have a table.
- Linking follows today's rules: the person must be able to edit both accounts' Spaces. An automatic run must not link across Spaces in a way that reveals one to people who may not see it.

## Other ideas
- **Debt payoff planner** (snowball or avalanche) from loan and card balances plus interest rates.
- **Cash-flow forecast** from recurring items.
- **Budget alerts and notifications**, once there is a notification system.
- **Rollover and envelope budgeting**, only if people ask: both add concepts the simple budget deliberately avoids.
- **Undo for a CSV import** (soft-remove everything from one batch).
- **Moving a bank-fed account that has history to another Space.**
- Items already listed under "Later" in `scope-v1.md`: AI Assistant, Investments LilyPad, PDF import, passkeys, community LilyPads, merge restore, Tailscale, one-click updates, Pi image.
