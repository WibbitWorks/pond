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

- Argon2 parameter tuning on a Pi, and the password strength check.
- Dependency licences, and a check that the production image has no test or development files.
- Testing with tools: nobody has tried to attack a running Pond (for example by sending malformed requests, oversized bodies or a hostile backup file).

## Backup and restore review (2026-12-02)

A read of everything in `apps/server/src/backup/`, the backup routes and `repos/backupDb.ts`, at `main` after PR 44. **No high or medium problem found.** Six smaller differences, listed below; **B1 to B4 and B6 were fixed the same day; B5 is accepted and documented.** Item B1 was also tried (a test database); the rest are from reading, not from running an attack.

### What held

- **The archive reader** accepts only paths the manifest lists, each once, with the exact size and checksum it states. The manifest must be the first entry (16 MB at most), every path must match a fixed shape with no dots (so no `..`), and links, folders, extended headers and trailing data are refused. Nothing is compressed, so a small file can't unpack into a huge one.
- **Before any expensive work,** the unencrypted header is checked: only a passphrase header, and no more memory than Pond allows. The first-run screen allows only what Pond writes (work factor 18).
- **Uploads** must say their size, stay under the limit, be `application/octet-stream` and uncompressed, and find three times their size free. Only one restore step runs at a time.
- **Restore changes nothing live until the restart.** A safety copy comes first (and if it fails, nothing goes ahead). The swap is renames in the data folder with a journal and folder syncs; a power cut finishes or undoes it, and a restored database that won't open is put back. The journal's id is limited to letters, digits and dashes. Everyone is signed out afterwards.
- **The uploaded database is opened read only with `trusted_schema` off** for the integrity, key and count checks, and every table and column name taken from it is quoted.
- **Making a backup:** a SQLite snapshot (not a file copy), written to a `.partial` file, read back and checked in full before it takes its name; files `0600`; files can't be deleted while it runs. Downloads are single-use, tied to the session and expire after 15 minutes; a folder backup needs its marker file; tidying removes only this install's own names and only after a newer good backup.
- **Links in the files folder** are never followed (only ordinary files with the file store's names are backed up).

### Differences found

| # | Severity | What | Recommendation |
|---|---|---|---|
| B1 | Low, fixed | **(Fixed 2026-12-02: such a backup is refused before any migration runs.)** **A crafted backup can hang Pond.** The trial migration opens the uploaded database for writing and runs Pond's migrations on it. A trigger in that file (for example one that runs an endless recursive query when a migration row is added) never finishes. The database library is synchronous, so the whole server freezes and the backup lock is never released; it needs a restart. **Tried:** a test database with such a trigger froze the trial migration for the full 20-second limit. Reachable with no account on the first-run restore screen, and by an administrator who restores a file from someone else. Live data is not touched | Refuse a backup whose database holds anything but ordinary tables and indexes (Pond's own migrations create no triggers or views), checked before the trial migration |
| B2 | Low, fixed | **(Fixed 2026-12-02: a restore upload is cut off after 60 seconds with no bytes.)** **A first-run upload can hold the backup lock for as long as it likes.** Restore uploads are exempt from the 5-minute body deadline, and the lock is held while the body arrives. A slow or stalled upload started before the first account exists keeps every backup "busy" after the owner has signed up, until it ends or Pond restarts. First-run uploads are also not counted by the attempt limit, and a new upload throws away another person's staged restore | Replace the exemption with a stall timeout (no bytes for 60 seconds), which suits a big upload and stops a stuck one. Optionally count first-run uploads in the same limit as failed checks |
| B3 | Low, fixed | **(Fixed 2026-12-02: the common-password check now applies; no generated-phrase suggestion in the screen yet.)** **The backup passphrase is only checked for length (12).** A backup holds the master key and all data, and is meant to leave the house, so this passphrase is the only thing an offline guesser faces (scrypt at 2^18 slows them, but a weak 12-character phrase still falls). Login passwords get the common-password check; this does not | Apply the same check, and suggest a generated phrase of several random words in the screen |
| B4 | Info, fixed | **(Fixed 2026-12-02: the cap is 18 for everyone.)** **A signed-in administrator's restore accepts a file asking for 1 GB** (work factor 20), against a documented 256 MB and Pond's own work factor of 18. A Pi with 1 to 2 GB of memory could be killed by the memory use. The first-run screen already caps at 18 | Cap at 18 for everyone, or at 19 if a future Pond raises its own |
| B5 | Info, accepted | **(Accepted 2026-12-02 and written into `backup-restore.md` and `security.md`: don't share the folder. Real effect is a shared "keep" count, not sudden loss.)** **A restored copy keeps the install id,** so if it is pointed at the same backup folder (for example a trial restore on a second Pi sharing the share), its tidying treats the original's older backups as its own and removes those beyond "keep" | Give a restored Pond a new install id, which means older files are simply never tidied. Needs a decision |
| B6 | Info, fixed | **(Fixed 2026-12-02.)** **A damaged database in a backup can end the check with a generic error** instead of "damaged backup" (for example a non-JSON settings value in the key check). It fails closed; only the wording is poor | Treat any failure in these checks as a damaged backup |

### Not covered

- Running the restore end to end on a Raspberry Pi, and timing the scrypt setting there (still open in `backup-design.md`).
- The backup tests (read the code, not the tests), and a fuzzing run of the archive reader with hostile files.
- The web screens for backup and restore.

## Tax ID review (2026-12-02)

A read of how the Business pad handles tax IDs (SSN, EIN or other): `lilypads/business/src/` (`profile.ts`, `people.ts`, `validation.ts`, `logic.ts`, the reveal and input components), the host's route gating, secrets and audit code (`apps/server/src/lilypads/host.ts`, `audit.ts`, `logger.ts`), and the password re-check route. **No high or medium problem found.** Four smaller differences below, **all closed the same day** (T1 and T2 fixed, T3 and T4 noted in `security.md`). A new test now pins down the cross-Space and non-member cases (`apps/server/src/lilypads/business.test.ts`); the rest is from reading.

### What held

- **Reveal routes** (`GET /profile/tax-id`, `GET /people/:id/tax-id`) need the Space **owner** role, a password re-check in the last 5 minutes and the pad being on, in that order, and answer with `Cache-Control: no-store`. The re-check is limited by the same per-person wait as password changes. Viewers and editors get 403.
- **Another Space's records are out of reach:** a person asked for through a different Space (even one the same owner has) and a profile that holds nothing both answer 404, and a signed-in user with no membership gets 404 even after a re-check. (Administrators act as owners everywhere by design, `business-pad-design.md` decision 2, and also need the re-check.)
- **Stored encrypted** with the core crypto module (AES-256-GCM), shown masked to its last four characters (none at all when it has fewer than six), never in a list response, an export or a report. Bad input is refused with a message that doesn't repeat what was typed (tested).
- **Never in the audit log:** reveals and changes record only that they happened (`taxIdChanged: true`), and the host adds its own `reauth_access` entry whether or not the pad remembers to.
- **Never in logs:** Pond logs no request bodies, and errors are logged by name and message only.
- **The screen** clears a shown ID when you switch records or press Hide, and the entry box has autocomplete off.

### Differences found

| # | Severity | What | Recommendation |
|---|---|---|---|
| T1 | Low, fixed | **(Fixed 2026-12-02: the host adds the signed-in user's id to the entries a pad records, and the activity log shows "Name, using App".)** **A reveal is recorded in two entries that don't name each other.** What the pad records (`taxid.revealed`, with the person) shows the app as the actor, not the person who asked. What the host records (`reauth_access`, with the user) says only that someone "opened private information in an app", with the route but not which record. The two can be matched by time, but not with certainty if two reveals are close together | Have the host add the signed-in user's id to every entry a pad records for a request (set by the host, so a pad can't change it), so the one entry says who revealed whose |
| T2 | Info, fixed | **(Fixed 2026-12-02.)** **The log and audit deny-lists name `ssn` and `ein` but not `taxId`,** the field the Business pad actually uses. Nothing logs it today, so this is only a safety net that has a hole | Add `taxId` and `tax_id` to both lists |
| T3 | Info, mostly fixed | **(Noted in `security.md`, 2026-12-02. A revealed ID now hides itself after 30 seconds or when the tab goes to the background. A password on every reveal was considered and left out: Pond is for small businesses, and the cost is friction.)** **One password re-check allows any number of reveals for 5 minutes,** and a shown ID stays on screen until Hide or leaving the page. Each reveal is audited | Fine for a home install. Note in `security.md` |
| T4 | Info, noted | **(Noted in `security.md`, 2026-12-02.)** **Deleting a person removes their record, documents and files, but not earlier backups, safety copies, or unused space in the database file.** The ID is still encrypted there, and a backup holds the key too | Say so in `security.md` (the same caveat as the typed-name cleanup) |

An administrator being able to reveal every Space's tax IDs is by design, and worth knowing if one person's separate business (a spouse's, say) is a Space in a Pond whose administrator is someone else: they can see its people's IDs after a password re-check, and the reveal is recorded.

## Documents and file store review (2026-12-02)

A read of the Business pad's documents routes (`lilypads/business/src/documents.ts`), the host's upload and download handling (`apps/server/src/lilypads/files.ts` and `host.ts`), the file store (`apps/server/src/files/store.ts`), and the SDK's content detection and name cleaning (`packages/sdk/src/files.ts`). **No high or medium problem found.** Four smaller differences below, **all closed the same day** (D1 and D3 fixed, D2 and D4 noted in `security.md`). A new test (`apps/server/src/lilypads/business.test.ts`) pins down the documents behaviour through the real host. D1 was also tried: a document downloaded 6 minutes after sign-in, with no password asked.

### What held

- **Owners only:** list, upload, download and delete need the Space owner role and the pad being on. An editor gets 403 on all of them (tested), and the upload isn't even read until sign-in, CSRF, role and pad checks have passed.
- **Judged by contents, not by name:** only PDF, JPEG and PNG are accepted, from the file's first bytes. An HTML page named `w4.pdf` is refused (tested). 15 MB at most, compressed uploads refused, and the 5-minute body deadline applies.
- **Stored encrypted** with the master key (AES-256-GCM), with the pad, Space and file id authenticated, so a file copied or renamed elsewhere won't open. Files are named by Pond's own ids only (checked against a strict pattern, so an id can't be a path), written `0600` in `0700` folders, under a temporary name first and renamed.
- **No stray files:** a request that fails after its file was stored removes the file (tested, including a person who doesn't exist).
- **Inside the Space:** the file's location comes from the request's Space, so another Space's owner gets 404 for a document or a person that isn't theirs (tested).
- **Downloads** are always attachments with the detected content type, `nosniff` and `no-store`, and a name cleaned of paths, control and direction-changing characters, with an ending that matches the contents.
- **Deleting a person** removes their documents and files (the file first, so a stopped delete can be repeated), and removals wait while a backup runs.
- **Audit:** added, downloaded and deleted are recorded with the document's id and its type only, never a name or contents.

### Differences found

| # | Severity | What | Recommendation |
|---|---|---|---|
| D1 | Low, fixed | **(Fixed 2026-12-02: the download route needs the re-check.)** **Documents download without the password re-check, but a typed tax ID needs it.** The document types include "Tax form" and "ID", which in practice means W-4s, W-9s and I-9s and licence scans: pages that carry the same SSNs. A signed-in owner can download them 6 minutes after signing in. Each download is audited and (since T1) names who asked | Add `reauth: true` to the download route. The host already sets `no-store` and records a `reauth_access` entry for such routes, and the web app already asks for the password when a download answers `reauth_required` |
| D2 | Info, noted | **(Noted in `security.md`, 2026-12-02.)** **A file is judged by its first bytes only.** A PDF can carry scripts or embedded files that the person's own PDF reader may run. It is always downloaded, never opened inside Pond | Accepted for files an owner uploads themselves. Note in `security.md` |
| D3 | Info, fixed | **(Fixed 2026-12-02: the name is cleaned when the document is added.)** **The stored file name is shown as typed;** only the download name is cleaned. Direction-changing characters could make a name read differently on screen | Clean the name with the same function when the document is added |
| D4 | Info, noted | **(Noted in `security.md`, 2026-12-02.)** **A power cut in the middle of saving can leave a `.tmp` file** that nothing removes (it is not backed up, so it only takes space), and the folder isn't synced after the rename, so in a rare case a document could point at a missing file (download answers 404) | Fine as it is. Note in `security.md` |

## CSV import review (2026-12-02)

A read of the import routes (`apps/server/src/routes/imports.ts`), the parser and column mapping (`apps/server/src/imports/`), the shared limits (`packages/shared/src/imports.ts`) and the way the web dialog sends a file. **No high or medium problem found.** Three smaller differences below, **closed the same day** (C1 and C2 fixed, C3 left for the Pi trial). Tried: the parser against hostile files at the size limit (now a permanent test), and an import of huge amounts followed by the reports.

### What held

- **Who and how big:** editors and owners only (a viewer gets 403, a stranger 401, tested); the file is read only for someone signed in; at most 6 million characters, 20,000 rows and 50 columns, checked while parsing; and an account from another Space answers 404 (tested).
- **The parser is bounded.** Files at the limit made of nothing but line breaks, commas, quote marks, one huge cell, or millions of short rows each finish in about a quarter of a second or less, with a clear refusal where the limits apply. Nothing in it can loop, and it builds no patterns from the file.
- **Two steps:** a preview saves nothing; the commit parses the file again and saves everything in one database transaction, each row with one split that equals the amount, so the splits-add-up rule holds.
- **Money stays integer:** amounts are read as text into cents, with no floating point; European formats, scientific notation (`1e5`), hexadecimal and non-ASCII digits are refused rather than guessed.
- **Duplicates** are compared only with the same account's transactions, and flagged for the person to decide, never dropped silently.
- **Spreadsheet formulas** in a description are stored as text; every export escapes them (the Business pad's report export, checked earlier), and the screens show text, never markup.
- **The batch** records only the file name and a row count in the audit log.

### Differences found

| # | Severity | What | Recommendation |
|---|---|---|---|
| C1 | Low, fixed | **(Fixed 2026-12-02: amounts over the manual limit are unusable rows; descriptions and payees are cut to 200 and 120.)** **Import skips the limits typing a transaction by hand has.** By hand an amount is at most 10 billion dollars, a description 200 characters and a payee 120. An import accepts an amount up to about 90 trillion dollars (the largest safe whole number of cents), and a description or payee as long as the whole file (3 million characters in the test). **Tried:** two such rows made the cash-flow report show 18,014,398,509,481,982 cents, which is past the safe range for whole numbers, so reports are no longer exact. An editor can do it on purpose, but so can a damaged file | Hold imported rows to the same limits: an amount over 10 billion dollars is an unusable row ("Amount is too large"), and a description and payee are cut to 200 and 120 characters (the preview shows what will be saved) |
| C2 | Info, fixed | **(Fixed 2026-12-02: a year outside 1900 to 2199 is an unusable row, and a four-digit year is taken as written.)** **Dates are barely range-checked.** A four-digit year below 100 is read as 20xx (`0001-01-01` becomes 2001), and anything from year 100 to 9999 is accepted, while the reports cover 1900 to 2199 | A year outside 1900 to 2199 is an unusable row ("Date out of range") |
| C3 | Info, noted | **(Noted 2026-12-02: add a 20,000-row import to the Pi trial.)** **A big import is one long synchronous step.** Committing 20,000 rows is a single database transaction, followed by the rules and events for each row, on the thread that serves everyone, and a preview of a 6 MB file costs about a quarter of a second each time with no limit on how often. Fine for a household, but not measured on a Raspberry Pi | Add a 20,000-row import to the Pi trial, and revisit only if it pauses Pond for more than a few seconds |

## Web app errors and addresses review (2026-12-04)

A read of the web app's request code, router, stores, sign-in screen and pad host (`apps/web/src/`), and a search of it and the pads for unsafe page, storage and navigation calls. **No high or medium problem found.** Five smaller differences below. Tried: opening the web app with no server behind it (W1), and reading the headers of two signed-in API responses (W3). The rest is from reading.

### What held

- **Nothing is inserted as markup:** no `v-html`, `innerHTML` or `eval` anywhere in the web app or pads. Error text, whether from the app's own list or the server's cleaned message, is shown as plain text.
- **The "next" address after sign-in can't leave Pond.** It must start with `/`, and the router writes it as a path on Pond's own host (it prefixes `/.`), so `//another-site` stays inside Pond.
- **Little is kept in the browser:** only the last chosen Space's id in local storage. The session cookie can't be read by scripts, and nothing is written to the console.
- **Outside links** (SimpleFIN) open with `noopener noreferrer`.
- **The password re-check dialog belongs to the core app;** a pad only learns whether it succeeded.
- **Pages a person may not use** say they aren't available; the server decides access in any case.

### Differences found

| # | Severity | What | Recommendation |
|---|---|---|---|
| W1 | Low, fixed | **(Fixed 2026-12-04: The app now says "Can't reach Pond" with a Try again button.)** **If Pond can't be reached, the app is a blank screen.** The first thing it does is ask who is signed in; when that fails (Pond restarting after a restore or update, or stopped), the app never starts and says nothing. **Tried:** with no server behind it the page stayed empty, with only an error in the browser's console | Show "Can't reach Pond" with a Try again button |
| W2 | Low, fixed | **(Fixed 2026-12-04: A 401 "unauthenticated" from any request now loads the sign-in page afresh, keeping the address to return to; a wrong password or code is not treated this way.)** **A session that ends while the app is open isn't noticed.** Only the first load treats a refusal as "signed out". Afterwards each action says "Something went wrong (unauthenticated)", the records stay on screen, and **Sign out does nothing** because the server refuses it too; only reloading helps | On a 401 from any request, clear what is on screen and go to the sign-in page |
| W3 | Low, fixed | **(Fixed 2026-12-04: Every `/api` response now carries `Cache-Control: no-store`.)** **API answers don't forbid storing.** Signed-in responses carry no `Cache-Control`, so a browser may keep copies of accounts and transactions in its disk cache after sign-out, which matters on a shared computer. **Tried:** the sign-in and Spaces responses had no `Cache-Control` header | Send `Cache-Control: no-store` on every `/api` response (the downloads and reveals that already set it are unchanged) |
| W4 | Info, fixed | **(Fixed 2026-12-04: Changing from one Space to another now starts the page again, so old records are gone and a late answer has nowhere to land.)** **After switching Spaces, a failed or late answer can leave the other Space's records on screen** under the new Space's name. Only someone with access to both sees it, but it could lead to editing in the wrong place | Clear a page's records when the Space changes, and ignore an answer for a Space that is no longer chosen |
| W5 | Info, fixed | **(Fixed 2026-12-04: Any other address now shows "That page doesn't exist".)** **An address that isn't a page shows an empty area** instead of saying so | A "That page doesn't exist" page |

## Testing a running Pond (2026-12-04)

A throwaway Pond on the development Mac, in production mode, with made-up users, two Spaces and both official apps, attacked over HTTP by script. It covered sign-in and sessions, forged requests (CSRF), every Space, app and administrator route as each kind of user, one Space's ids sent through another, malformed input, uploads, the spreadsheet export, and attempts to read files outside the web folder. **No high problem found.** Four differences below.

### What held

- **Access:** 236 requests as the wrong person or nobody (signed out, not a member, viewer on a change, editor on an owner action, ordinary user on an administrator route) were all refused as expected.
- **Spaces stay apart:** sending another Space's account, category, transaction, rule or app record through one's own Space was refused or found nothing, and nothing changed.
- **Sessions:** forged and planted cookies don't work; signing out, changing the password and disabling a user end sessions at once; a forged or borrowed CSRF token is refused; another website gets no cross-origin permission.
- **First run is closed** once an account exists, and an administrator without a second factor can only set one up. A recovery code works once.
- **Files and pages:** no request for a file outside the web folder was answered. A file that only claims to be a PDF is refused, a hostile document name is cleaned, and cells that could run as spreadsheet formulas are escaped.
- **Forged forwarding addresses** sent straight to Pond didn't get around the sign-in wait.

### Differences found

| # | Severity | What | Recommendation |
|---|---|---|---|
| P1 | Medium, fixed | **(Fixed 2026-12-04: An attempt now takes a place when it starts: a name or address has only as many places as it has free failures left, then one. Re-run: of 60 sign-ins sent together 5 were checked and 55 refused, and the same for the re-check.)** **The wait after wrong passwords doesn't hold against guesses sent all at once.** The count is checked before the password and raised only after, so every request already on its way is checked too. **Tried:** 60 sign-ins sent together were all checked, and the one with the right password got in; the same happened with 40 password re-checks. Password change is written the same way (from reading). It also lets someone who knows an administrator's password try many second-factor codes in one go | Count an attempt before checking it, so no more than the allowed number can be waiting for one username or address |
| P2 | Low, fixed | **(Fixed 2026-12-04: Unreadable requests are logged only at debug level, as the kind of error and never its message.)** **A badly formed request can put part of itself into the log.** The reader's error message quotes the text it choked on, and Pond logs that message. **Tried:** part of a made-up password in broken sign-in JSON appeared in the log, against the rule that secrets are never logged. The web app doesn't send broken requests, so it takes another program or a damaged request | Log the kind of error only, never its message, for requests that can't be read |
| P3 | Low, fixed | **(Fixed 2026-12-04: They now answer 400, 413 or 415, and are not logged as errors.)** **Requests Pond can't read answer "internal error" (500)** instead of saying the request was bad: broken JSON, a body that is too large, an unknown encoding, a malformed address. Each is logged as an unexpected error, which anyone can do without signing in. **Tried:** all four | Answer with the 400-range status the error already carries. One change fixes P2 and P3 |
| P4 | Info, fixed | **(Fixed 2026-12-04: A trailing dot is ignored before the name is checked.)** **The bank-address filter lets a trailing dot through:** `localhost.`, `name.local.` and `name.internal.` pass, though security.md says they are refused. Administrator only, port 443 with a valid certificate, and redirects are refused. **Tried:** the filter alone, with no request made | Ignore a trailing dot before checking the name |

### Not tried

Flooding or other attempts to overload Pond; Caddy and HTTPS in front of it; a real bank connection; a full restore; a Raspberry Pi.

## Dependency and licence review (2026-12-04)

What the production image ships: a reproduction of its package install from the lockfile (done on the development Mac; the image was built later, to check the D1 fix), a build of the web app, `pnpm audit`, the licence each package declares, and the pinned base images. **No known vulnerability in anything shipped, and no licence that clashes with AGPL-3.0.** The differences are below. This is not legal advice.

### What held

- **`pnpm audit --prod`:** no known vulnerabilities. CI runs the same check on every pull request.
- **Server packages (114 on the Mac):** all MIT, ISC, BSD-3-Clause or Apache-2.0. **Web app bundle (11 packages):** MIT or Apache-2.0.
- **Installing is held tight:** the lockfile is frozen, pnpm and both base images are fixed to exact versions, and only `argon2` and `esbuild` may run install scripts. Both native modules carry ready-built files for linux/arm64 and linux/amd64.
- **Caddy** is pinned to what its `2` tag points at today.

### Differences found

| # | Severity | What | Recommendation |
|---|---|---|---|
| D1 | Medium, before any image is published, fixed | **(Fixed 2026-12-04: The web build writes its licence report; the image keeps it, with `deploy/THIRD_PARTY_NOTICES.md`, under `/app/licenses/`. A test fails if a server package ships no licence file and isn't named there, or has a licence that doesn't fit AGPL-3.0. Checked in a built image (linux/arm64): both files are there and readable, its 113 server packages show only fitting licences, the three without a licence file are the three named, and Pond starts.)** **The image doesn't carry the licence notices it must.** The built web app has none for its 11 packages (MIT and Apache-2.0 require them), and three server packages ship no licence file (`drizzle-orm`, `@epic-web/invariant`, the `esbuild` platform program). **Tried:** a web build searched for notices | Have the web build write its licence report (built into Vite, no new dependency) and add a notices file with the Apache-2.0 text and the three server packages. Already planned (`ship-design.md`, decision 12) |
| D2 | Low, fixed | **(Fixed 2026-12-16: the pin moved to 26.15.0, the 7 December security release.)** **The Node base image is behind.** It holds 26.13.1; 26.14.0 is out (not labelled a security release), and Node has announced security releases rated High for on or after 9 December 2026. Nothing tells us when a pinned version falls behind | Move the pin once the 9 December release is out, and check pins monthly or let Dependabot propose them |
| D3 | Info, fixed | **(Fixed 2026-12-04: The workflow now has read-only access. Its actions are still named by tag.)** **The checking workflow has no `permissions:` limit** and names its actions by moving tags, so its access depends on the repository's settings | Give it read-only access |
| D4 | Info | **Four moderate advisories in test-only packages** (`glob` and `minimatch`, under `@vue/test-utils`). Not shipped | Leave until the package updates |
| D5 | Info | **The running app has no link to its source.** AGPL section 13 asks this of people who change Pond and let others use it over a network; a link makes that easy for them | A "Source code" link in Settings, if wanted |

### Already known

The root `LICENSE` (AGPL-3.0) was added 2026-12-09. The MIT SDK takes types from `@pond/shared`, which is part of the AGPL core (`lilypad-contract.md`: decide before publishing the SDK).

### Not covered

The Debian packages and Node itself inside the base image beyond the version (no image scanner was used), and packages used only to develop or build.

## What I would fix, in order

1. Items 1, 2 and 4 in one small change, with tests and a browser check for the policy. **Done.**
2. Item 3, the repeated code. **Accepted for now.**
3. The notes in items 5, 6, 7, 9 and 10, and item 8, in one docs-and-health change. **Done.**

W1 to W5 are fixed (2026-12-04).

P1 to P4 are fixed (2026-12-04), and the attacks were run again.

D1 and D3 of the dependency review are fixed (2026-12-04).

Next: its D2 after 9 December, then the rest of the "Not covered" lists.
