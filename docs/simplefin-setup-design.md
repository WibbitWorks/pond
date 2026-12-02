# SimpleFIN setup and limits: design

**Status: approved 2026-12-01 (all 13 decisions). Built in two changes: the protections (8 to 10), then the screens (1 to 7).**

Make connecting SimpleFIN clearer, stop one person's mistakes from looking like a dead connection, and keep Pond inside SimpleFIN's published limits.

## Why

A first real attempt showed three problems:

1. **The screen says "Connect a bank," but a setup token links Pond to a SimpleFIN login,** not to a bank. The example name "Chase and Ally" and the empty-list text both suggest a token for each bank.
2. **A failed connection looked dead.** SimpleFIN accepted the token, then answered `400` when Pond listed the accounts. The connection kept its access address, but showed a bare error and could only be disconnected. Two attempts left two such entries (fixed separately: a disconnected connection with no accounts can now be removed).
3. **Pond's limits are looser than SimpleFIN's.** Its developer guide, read 2026-12-01, expects **24 requests a day or fewer** and says going well beyond can get a token disabled. Pond lets a person press "Sync now" every five minutes.

## What we know

| | |
|---|---|
| **From SimpleFIN's pages** | A setup token is one-time, and is exchanged for one access address. Bridge allows up to 25 institutions and 25 apps ($1.50 + tax a month, or $15 + tax a year). The user can disable an access token, and apps have no way to revoke one. `/accounts` takes a 90-day window. SimpleFIN doesn't document a `400` |
| **From a real trial (2026-12-01)** | One SimpleFIN login can hold two separate banks |
| **Still unknown** | Whether a bank linked later appears under the same address; whether a connection can be limited to some accounts; what caused the `400`; whether SimpleFIN allows linking another person's accounts under your login |
| **From Pond's code** | One connection finds every account behind it. A normal sync also adds any account it hasn't seen, hidden and set to "Not tracked" |

## Decisions to approve

| # | Question | Recommendation |
|---|---|---|
| 1 | What does the screen call this? | **SimpleFIN.** A list of SimpleFIN accounts, one per SimpleFIN login. The first time: three short steps (add your banks at SimpleFIN, create a setup token, paste it here) and **Connect SimpleFIN**. After that: **Add another SimpleFIN account** |
| 2 | Several SimpleFIN logins | **Supported, in plain view.** Someone with their own login, such as a spouse with her own business, needs their own token and so their own connection |
| 3 | The name | **"Whose SimpleFIN account is this?"** Prefilled "SimpleFIN" for the first, required and empty for the next ones. (Replaces "Name for this connection") |
| 4 | The token | **Never stored.** Pond keeps only the access address, encrypted, and clears the token from the form (already so) |
| 5 | The token works but listing accounts fails | **Keep it as "Connected, but Pond couldn't list the accounts,"** with the reason and **Try again**. No new token needed |
| 6 | Choosing Spaces | **After connecting, "N accounts found."** Each account starts as "Not tracked" with a Space picker (the existing card, with clearer wording). Pond syncs only accounts that have a Space |
| 7 | Adding a bank later | **Link to SimpleFIN in a new tab.** A normal sync finds the new account. **Remove the "Find new accounts" button,** which only adds requests. Reworded to match whatever the real result of the "linked later" test is |
| 8 | Request limit | **A per-connection budget.** Pond counts its requests in the last 24 hours (kept in settings so a restart doesn't reset it): **manual syncs stop at 12, scheduled ones at 20,** leaving room under SimpleFIN's 24. Blocked: "SimpleFIN asks apps to check about 24 times a day. Try again after 3:40 PM." The five-minute minimum stays. These numbers are my judgment; revisit after real use |
| 9 | History window | **Stay inside 90 days.** First sync asks for 89 days. Later ones start 14 days before the last, but never earlier than 89 days ago; after a longer gap the card says older history couldn't be fetched, and CSV import can fill it |
| 10 | Error messages | **Say what SimpleFIN said.** For a refusal other than 402 and 403, show the status and up to 200 characters of its plain-text answer, with markup removed. **Never the request address** (it holds credentials) |
| 11 | Who can connect | **Administrators only, as now.** A spouse's token goes to an admin, who sees her account names and types in Settings (not balances or transactions, which stay in Spaces). Connecting for yourself, from your own sign-in, goes in "Later" |
| 12 | Existing connections | **No data change.** Wording and buttons only |
| 13 | Order | **Two changes.** First the protections (8, 9 and 10), which matter before real use. Then the screens (1 to 7) |

## What the person sees

1. **No connection yet:** a short explanation and the three steps. One button.
2. **Connected:** each SimpleFIN account is a card: whose it is, status, last check, its accounts and their Spaces, **Sync now**, and **Disconnect**.
3. **Connected but not listed:** the same card, with the reason and **Try again**.
4. **Disconnect:** unchanged: it forgets the address and says SimpleFIN must also be told to stop.
5. **Sync paused for today:** the budget message in decision 8, instead of a bare error.

## Rejected: showing SimpleFIN inside Pond

Pond can't read a page from another site shown in a frame, so it could not learn the accounts from it. Pond already gets them from the access address. It would also mean loosening Pond's own page rules and putting a bank-related sign-in in a window people can't verify. A link that opens SimpleFIN in a new tab is enough.

## Tests

- **Budget:** the counts reset as old requests age out; manual and scheduled limits; a restart keeps the count; two connections count separately; a refused sync makes no request.
- **Window:** a first sync, a normal one, and one after a long gap, each asking for the right start date; the "older history" notice.
- **Errors:** a `400` with text, with markup, with a very long body and with no body; the request address never appears; 402 and 403 keep their wording.
- **Listing fails:** the connection keeps its address and shows "Connected, but…"; **Try again** works without a token.
- **Screens:** each state above; the name rules; "Add another"; no "Find new accounts"; the budget message.
- **By hand, on a real account,** the owner's trial: whether a bank linked later appears, and the cause of the `400`.

## Docs to change when built

`scope-v1.md` (the SimpleFIN limits item is now documented), `architecture.md` (the sync flow: how often, windows, budget), `security.md` (error text), `future.md` (connecting from your own sign-in), `decisions.md`.

## Not in this change

Connecting from each person's own sign-in, adding a bank from inside Pond, a count of requests shown to the person, and changing what Pond syncs.

## Sources

Read 2026-12-01: [SimpleFIN developer guide](https://beta-bridge.simplefin.org/info/developers), [protocol (2.0.0 draft)](https://www.simplefin.org/protocol.html) and the [Bridge home page](https://beta-bridge.simplefin.org/).

## As built: amendment to decision 9 (2026-12-01)

A first sync on a real account brought SimpleFIN's own warning: a request for more than 45 days "exceeds recommended range of 45 days" and "may be capped". Pond now asks for any window over 40 days in consecutive slices of at most 40 days, joins them before saving, and counts each as a request (the first sync is three). The 89-day cap stays.
