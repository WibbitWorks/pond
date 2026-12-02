# Security review against `security.md`

**Date:** 2026-12-02. **Item 10 of the real-Pi checklist** (`ship-design.md`). Read of the code at `main` after PR 42. **Partial:** see "Not covered".

Verdict: **no high or medium problem found, and nothing that blocks a test release.** Eleven smaller differences, listed below, each with a recommendation. **Items 1, 2 and 4 were fixed on 2026-12-02. Item 8 was fixed and 5, 6, 7, 9 and 10 written into `security.md` the same day. Item 3 was accepted for now** (see below); 11 needs nothing.

## What was checked and held

- **Every route is behind a gate.** The only open routes are health, setup status, first-run setup, first-run restore and sign-in, and the last three are guarded inside. Everything else declares `requireAuth` (plus `requireAdmin` where it should), or goes through the one Space router, which records each route so tests can prove a non-member gets 404. Roles on Space routes are sensible (reads `viewer`, writes `editor`, membership and pad switches `owner`).
- **Sessions and CSRF:** 256-bit tokens, only a hash stored, `HttpOnly`/`SameSite=Strict`/`Secure` in production, idle and absolute limits, revoked on password change and when a user is disabled, double-submit CSRF checked against the stored hash.
- **Sign-in:** Argon2id, a dummy hash for unknown names (no timing tell), per-address and per-name waits, nothing typed is recorded, admins can do nothing until they have 2FA.
- **Sensitive actions** (backups, restore, passphrase, settings) need the password again, and downloads are single-use and tied to the session.
- **Secrets:** AES-256-GCM with a fresh nonce, key file `0600`, never logged (the server logs almost nothing and only error names and messages), never in the audit log.
- **Input:** zod at the boundary, no `v-html`, no queries outside the repositories, no `RegExp` built from user text, and the rules wildcard matcher can't take exponential time.
- **Backups:** the archive reader refuses links, folders, extended headers, bad checksums and trailing data; first-run restore is limited as designed.
- **LilyPads:** none touch the database or the server's code; uploads and downloads go through the host after the gates.
- **Deployment:** Pond publishes no port, runs as user 1000, read-only, all capabilities dropped, no new privileges; Caddy is pinned by digest, has no admin interface and serves one address.
- **Dependencies:** `pnpm audit --prod` is clean. Four moderate findings exist, all in development tools (a test library's file-matching packages and a build tool's development server); CI gates `--prod` at `high`.

## Differences found

| # | Severity | What | Recommendation |
|---|---|---|---|
| 1 | Low, fixed | **(Fixed: styles and fonts now only from Pond.) The content security policy is wider than `security.md` says.** Helmet's default allows styles and fonts from any `https:` address (`style-src 'self' https: 'unsafe-inline'`, `font-src 'self' https: data:`). Scripts, connections, frames and objects are already tight | Set `style-src 'self' 'unsafe-inline'` and `font-src 'self' data:`, after checking in a browser that nothing the app needs loads from elsewhere |
| 2 | Low, fixed | **(Fixed: the reader now runs only for someone signed in, and each request has a 5-minute body deadline, except backup uploads.) A 7 MB JSON reader runs before anyone has signed in** on the import route (it is mounted ahead of the session check), and the server's request timeout is one hour for every route. Someone on the network can hold large, slow bodies open | Mount the large reader after sign-in, and keep the long timeout only for backup uploads (the first-run upload stays open by design) |
| 3 | Low, accepted | **(Accepted 2026-12-02: low risk, needs a schema change; in `future.md`.)** **An authenticator code can be used again** within its time window, which accepts about 90 seconds in all | Remember the last accepted code per person and refuse a repeat. Needs the password too, so the gain is small |
| 4 | Low, fixed | **(Fixed: the cookie lasts 30 days, the server keeps the idle time.) The sign-in cookie doesn't slide.** The server's idle timer moves with use but the cookie keeps its first expiry, so someone working for 12 hours is signed out | Give the cookie the 30-day absolute expiry and leave idle timing to the server (a bug in practice, not a leak) |
| 5 | Info, noted | **Anyone on the network can lock out a known username** for 30 seconds up to 15 minutes by failing five times. This is the cost of a per-name limit | Say so in `security.md` as an accepted trade-off for a home install |
| 6 | Info, noted | **Encrypted values aren't tied to their row.** Someone who could write to the database file could swap two encrypted values. They would already hold the key (threat model: the drive is trusted) | Note in `security.md`. Add the row and column as authenticated data if the key is ever kept apart |
| 7 | Low, noted | **SimpleFIN address checks look at the name only.** A public name that points to a private address passes, and the two requests are to addresses an administrator supplies. Redirects are refused and the reply is never shown, apart from the cleaned error text | Note in `security.md`. Checking the resolved address would add code for an administrator-only path |
| 8 | Info, fixed | **The health page tells anyone the version and database version** | Return `ok` only; the container check uses the status code |
| 9 | Info, noted | **`trust proxy` is set to `uniquelocal`,** so a device with a home-network address that reached Pond directly could forge its address and dodge the per-address limits. Pond publishes no port, so only Caddy can reach it | Note in `security.md`: never publish Pond's port |
| 10 | Info, noted | **Accounts created by an administrator keep the password the administrator chose.** Nothing forces a change, and 2FA is required of administrators only | Say so in `security.md`. Consider asking for a new password at first sign-in later |
| 11 | Info, no action | **The four development-tool audit findings aren't gated by CI** (`--prod`, `high`) | Fine as it is; revisit when the tools update |

## Not covered

This was a read of the places an attacker reaches first, not every line. Not reviewed, and still owed before 1.0.0:

- Backup creation, the restore staging and swap code, and the file gate (`apps/server/src/backup/`, other than the archive reader).
- Argon2 parameter tuning on a Pi, and the password strength check.
- The Business pad's tax-ID reveal routes and the file store and content detection.
- The CSV import parser, and the web app's own handling of errors and addresses.
- Dependency licences, and a check that the production image has no test or development files.
- Testing with tools: nobody has tried to attack a running Pond (for example by sending malformed requests, oversized bodies or a hostile backup file).

## What I would fix, in order

1. Items 1, 2 and 4 in one small change, with tests and a browser check for the policy. **Done.**
2. Item 3, the repeated code. **Accepted for now.**
3. The notes in items 5, 6, 7, 9 and 10, and item 8, in one docs-and-health change. **Done.**

Next, read the "Not covered" list, starting with the backup code, since it takes untrusted files.
