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

## Say why there's no last backup after a restore
Noticed in the Pi trial: a restore clears the "last saved" times on purpose, so the screen says "Never" while older backups sit on the drive. Say "None since you restored" instead.

## Install guide, step 4: show only `sudo mount -a`
Noticed by the owner: the "once Pond is running" command in step 4 restarts Pond, which isn't ready at that point of a first install. Show only `sudo mount -a` there, and keep the restart where someone with a running Pond will look for it, such as "If something goes wrong".

## Catch a mistyped time zone before Pond starts
Noticed after release: `American/Chicago` instead of `America/Chicago` left Pond restarting over and over. `docker compose config -q` passes, and the reason is only in the log, as a block of error text. Check the time zone before starting, and say in one plain line what's wrong and how to fix it. The install guide could also fill it in from `timedatectl show -p Timezone --value` instead of having it typed.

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

## Other ideas
- **Debt payoff planner** (snowball or avalanche) from loan and card balances plus interest rates.
- **Cash-flow forecast** from recurring items.
- **Budget alerts and notifications**, once there is a notification system.
- **Rollover and envelope budgeting**, only if people ask: both add concepts the simple budget deliberately avoids.
- **Undo for a CSV import** (soft-remove everything from one batch).
- **Moving a bank-fed account that has history to another Space.**
- Items already listed under "Later" in `scope-v1.md`: AI Assistant, Investments LilyPad, PDF import, passkeys, community LilyPads, merge restore, Tailscale, one-click updates, Pi image.
