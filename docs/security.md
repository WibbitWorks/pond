# Security baseline

Pond holds a household's complete financial picture, plus SSNs and EINs for business payroll. The data is read-only with respect to the banks (SimpleFIN cannot move money), but it is highly private.

## Threat model

| Risk | Defense |
|---|---|
| Someone else on the home Wi-Fi | Login required on every route; HTTPS via Caddy; secure cookies; login rate limits |
| First-run admin hijack | Setup closes as soon as any account exists and refuses requests from other origins. **Until then, whoever can reach Pond can claim it** (see "First run") |
| Weak or stolen passwords | Argon2id; TOTP 2FA; re-enter password for sensitive actions |
| Household members seeing each other's data | Every API call checked against Space membership and role; deny by default |
| A copy of the database or files folder alone | Secrets and uploaded files encrypted with AES-256-GCM, key stored separately |
| Pi or drive stolen | **Not protected in v1:** the key is on the same drive as the data |
| Exposed to the internet | v1 is home-network only; no port forwarding |
| Bad or tampered update | Signed release images; automatic backup before migrations |
| Malicious LilyPad | v1 runs official pads only; API built for later isolation |
| Injection, XSS | zod validation; Drizzle only; strict CSP; no `v-html` with user data |
| Not knowing what happened | Audit log, which admins can read in Settings → Activity log (newest first, read only). The screen shows only chosen details of each entry. **What is typed as a username is never recorded** (see "Sign-in records") |

## Authentication

- **First run:** there is no setup code (`simple-setup-design.md`). While Pond has no account, **anyone who can reach it** can create the admin account or restore their own backup onto it, and the same is true if it ever loses its database. So set Pond up as soon as it starts, and never make a new Pond reachable from the internet. What protects it, with nothing for the user to do: both close once any account exists (checked on every request, and creating the first admin is all-or-nothing); both refuse requests a browser marks as coming from another origin (`Sec-Fetch-Site`), including another app on the same machine, and Pond never allows another origin to send it JSON or files; Caddy serves only the configured address; and first-run restore is limited (see "Backups"). The setup screen warns anyone who has used this Pond before to stop.
- **Passwords:** Argon2id with OWASP-recommended parameters, tuned to stay under ~500 ms on a Pi 4. Minimum 12 characters, and a check against a small common-password list.
- **TOTP 2FA:** strongly encouraged, and required for admins. Secrets are stored encrypted, with one-time recovery codes. **A code can be used again within its time window** (about 90 seconds); stopping that needs the last accepted code stored per person (a schema change). Accepted for a home install, since the password is needed too; revisit if Pond is ever reachable beyond the home network (`future.md`).
- **Passkeys:** **not in v1**. WebAuthn needs HTTPS on a real hostname, and browsers reject IP addresses. A home-network-only install usually has neither. Passkeys come with remote access (Tailscale provides real certificates) or once local HTTPS with a trusted hostname is set up.
- **Rate limiting:** per IP and per username, with exponential backoff, and audit entries on lockout. An attempt is counted **when it starts**, so guesses sent all at once get no more checks than guesses sent one by one (sign-in, password re-check and password change). A request Pond can’t read is refused with a 400-range answer, and its contents are never logged. **Accepted trade-off:** because one limit is per username, anyone on the network who knows a username can lock that person out for 30 seconds up to 15 minutes by failing five times. The household is trusted; the limit protects against guessing.
- **Accounts an administrator creates** keep the password the administrator chose; nothing forces a change at first sign-in, and 2FA is required of administrators only. Share the password privately and ask the person to change it.
- **Sign-in records:** a failed sign-in or lockout records the time and the address, and which account if one matched. **Nothing typed is recorded,** because it may be a password in the wrong box. Sign-in attempts refused during a wait are counted and saved as **one entry for each address and waiting period** (address, number, first and last time), so a flood is visible but can't fill the log. Beyond 500 addresses at once, the rest share one entry. The count is saved within about a minute of the wait ending, with no further attempt needed, and when Pond stops normally; **a crash or power cut loses counts not yet saved,** though the lockout is already recorded. This covers the sign-in form only, not other waits (password re-check, first-run restore).
- **Removing earlier typed names:** migration 8 removed them from failed sign-ins and lockouts that weren't for an account, and Pond then rebuilds the database file so they aren't left in unused space or copied into new backups. **Backups made earlier still hold them, and so do safety copies, including the one made just before this migration;** the last 5 of each kind are kept. Rebuilding the file doesn't guarantee the drive itself has erased the old data.
- **Recovery:** if someone is locked out, run `docker compose exec pond pond admin reset-password <user>` on the Pi. With the production setup, run it from the `deploy` folder. With the development setup, run `pnpm --filter @pond/server pond admin reset-password <user>`. It prints a temporary password, signs that user out everywhere and is audited. `--remove-2fa` also turns off their authenticator; an admin must set it up again at the next sign-in. Physical access to the device is the trust anchor: nothing in the web app can reset another person's password.

## Sessions

- Random 256-bit token in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie. Only a hash of the token is stored.
- 12-hour idle timeout (kept by the server, which moves it with use), 30-day absolute limit (also the cookie's own lifetime). Sessions are revoked on password change and when an admin disables the user.
- When a session ends while the web app is open, the next request sends the browser to a fresh sign-in page, so records don't stay on screen. No `/api` response may be stored by the browser (`Cache-Control: no-store`).
- CSRF: SameSite=Strict plus a double-submit token on state-changing requests.
- **Re-authentication:** revealing an SSN or EIN, changing security settings, exporting a backup, or restoring requires the password again within the last 5 minutes (`sessions.reauth_at`).

## Authorization

- Admins can do everything. Everyone else acts through `space_members` roles:
  - **viewer:** read
  - **editor:** create and edit money data
  - **owner:** also manage members, Space settings and LilyPad enablement
- A Space always keeps at least one owner: the last one can't be removed or given another role.
- Only admins archive, restore or delete a Space. An archived Space answers 404 to every Space route (the shared middleware, so core and LilyPad routes alike) for everyone, admins included.
- Only admins can list users. A Space owner who isn't an admin adds someone by typing their exact username (`POST /api/spaces/:spaceId/members`). This tells an owner whether a username exists, which is accepted on a household install: only owners can ask, each addition is audited, and no user list is exposed.
- One middleware resolves the Space and role; route handlers declare the minimum role. There is a test for every route that a non-member gets 404 (not 403), so Space existence doesn't leak.
- Cross-Space split visibility follows `data-model.md`.

## Encryption at rest

- **Master key:** 32 random bytes. Default mode stores it in `/data/keys/master.key` with mode 0600, outside the database.
- **Whoever has the whole drive has the key,** and so can read everything, including bank connection details and tax IDs. The rest of the database (accounts, transactions) isn't encrypted at all. An optional startup passphrase is planned for later (`future.md`); it has not been built.
- **Field encryption:** AES-256-GCM with a random nonce per value, stored as `v1:<nonce>:<ciphertext>`. The version prefix allows key rotation later.
- **Encrypted fields:** `connections.access_url_enc`, `users.totp_secret_enc`, Business SSN and EIN, any API keys. In the UI, SSN and EIN show masked (`•••-••-1234`); the full value needs re-authentication.
- Full-disk encryption arrives with the prebuilt Pi image (later).

- **Encrypted values aren't tied to their row.** Someone who could write to the database file could swap two encrypted values. They would already hold the key (the drive is trusted, above). If the key is ever kept apart, add the row and column as authenticated data.
- **LilyPad files:** each file is encrypted with AES-256-GCM (random nonce, version byte), with its pad, Space and file ID authenticated so a moved file won't open. This protects a copy of the files folder on its own; in the default key mode it doesn't protect against theft of the whole drive.

## Backups

- A backup holds all data and the master key, protected only by its passphrase (age, scrypt). It is only as strong as that passphrase: at least 12 characters, and not on the common-password list (a phrase of several random words is best).
- Settings, making a backup and every restore step need an admin and the password re-check. A download is single-use and tied to the session that made it. On a new install, restore needs no account and closes once any account exists. An administrator can also restore a backup from the backup folder, chosen from a list: a name is only opened if it is in that list, which holds ordinary files and no links, so it can't reach anything else. The first-run screen has no list, since it needs no account. Because anyone who can reach a new Pond can use it, a backup there may ask for no more than the scrypt work factor Pond writes (18, for signed-in restores too), and an address must wait after five failed checks. Someone on the network can still interrupt a first-run restore by uploading their own file.
- Uploaded backups are untrusted: a strict archive reader, a staging folder, and checksum, integrity, key and version checks all pass before anything is replaced. A backup whose database holds anything but ordinary tables and indexes (triggers, views, virtual tables) is refused before any migration runs, since a trigger could keep the trial migration running forever and freeze the server. Restore uploads have no overall time limit, but one that sends nothing for 60 seconds is cut off.
- On this computer, backups are written only to the folder mounted for them. No local path is ever typed in the app. A restored Pond keeps its original's install id, so a restored copy must not share the original's backup folder: both would tidy one shared pool of "keep" files. Accepted rather than changed (`security-review.md`, B5).
- Whoever can sign in to the storage account can read or delete the files there. Reading their contents also needs the backup passphrase.
- Safety copies are unencrypted but never leave the data folder, beside the live database and key.
- The passphrase is never returned, logged or audited. Details: `backup-design.md`.

## Transport

- Caddy terminates TLS. In v1 it uses Caddy's internal certificate authority for a hostname like `pond.local`, or an IP address. `install.md` explains how to trust the root certificate on household devices, and what that trust means.
- No page or data is served over plain HTTP from the Pi to other devices: plain HTTP is only redirected, both on the HTTPS port and, when HTTPS is on 443, on port 80 (which can be turned off). Between Caddy and Pond it is plain HTTP on Docker's private network. In production, cookies are always `Secure`.
- HSTS is **off unless turned on** (`POND_HSTS`) and never covers subdomains, because it applies to every port on a host name.
- Caddy serves its authority's public certificate at `/pond-root.crt` without sign-in, so a device can fetch it. The private key is in the same folder, so every request on that address is rewritten to the one public file, and Pond's container has no access to the folder. A download made before a device trusts Pond could be swapped on the network, so the guide has the person compare its SHA-256 code with one from a trusted device or the Pi.
- Caddy replaces any `X-Forwarded-For` a client sends, so sign-in limits and the audit log use the connecting address. Pond trusts forwarded addresses from home-network addresses, so **never publish Pond's own port**: a device that reached it directly could forge its address and dodge the per-address limits. The compose file publishes only Caddy.
- `GET /api/health` answers `{"status":"ok"}` and nothing else (no version or database version); the container check uses the status code.
- No CORS. The web app and API share one origin.

## Application hardening

- Helmet headers and a strict CSP: scripts, connections, images, styles and fonts only from Pond itself, and no inline scripts (inline styles are allowed, which Vuetify needs). A request that is slow to send its body is cut off after 5 minutes, except a restore upload, which is cut off after 60 seconds of silence; and the 7 MB CSV upload reader runs only for someone signed in. Vue templates escape output; `v-html` is banned on user data.
- zod on every input; Drizzle for every query; upload size and type limits; uploaded files stored by UUID, never by user-supplied name.
- `pnpm audit` in CI; the lockfile is committed; native dependencies limited and approved. The CI workflow can only read the repository. Third-party licences ship in the image (`/app/licenses/`), and a test checks the server packages’ licences.
- pino with a redaction list (passwords, tokens, access URLs, SSN, EIN, cookies). Errors returned to the client never include stack traces.

- **LilyPad uploads and downloads** go through the host, never through pad code: nothing is read until sign-in, CSRF, role and enablement checks pass; compressed bodies are refused; the type is judged from the contents; downloads are attachments with `nosniff` and `no-store` and a cleaned name whose ending matches the content. Files are named by Pond's IDs only. The Business pad's document downloads need the password re-check, like a typed tax ID, since tax forms and ID scans carry the same numbers; the name is cleaned when the document is added, so the list reads the same as the download. A file is judged by its first bytes only, so a PDF may still carry scripts or embedded files that the person's own PDF reader could run; it is always downloaded, never opened inside Pond. A power cut while a file is being saved can leave a `.tmp` file that nothing removes (it is not backed up, so it only takes space), and in a rare case a document pointing at a missing file, which answers 404 on download.
- **Business tax IDs** (the business's own and each person's) are encrypted with the core crypto module, masked in every response except the two reveal routes, which need the password re-check and are audited. They are never in logs, the audit log or exports (`taxId` and `tax_id` are in both deny-lists). **Deleting a person removes their record, documents and files, but not earlier backups, safety copies or unused space in the database file;** the ID stays encrypted there, and a backup holds the key too. CSV exports escape cells that could run as spreadsheet formulas.
- **Password re-check** (5 minutes) guards reveals and other sensitive routes. One re-check allows any number of reveals in that time, and a revealed ID goes back to hidden after 30 seconds, or at once when the browser tab goes to the background (showing it again needs no new password while the re-check is recent); each reveal is audited, and the entry names the person who asked (the host adds it, so an app can't change it). The dialog belongs to the core web app; LilyPads never receive the password. (LilyPad code runs in the same browser page as core, which is acceptable only because v1 loads official pads alone.)

## Audit log

Recorded actions: logins (success and failure), lockouts, user and role changes, Space membership changes, connection add/remove, secret reveals, backup create/download/restore, LilyPad install/enable/update/uninstall, and settings changes. Each entry stores actor, target and Space, never secret values. Admins can view the log in Settings.

## Outbound requests (SimpleFIN)

Pond makes server-side requests to a URL an admin pastes (the SimpleFIN claim URL) and to the stored Access URL. Defenses: https only, port 443 only, no `localhost`, `.local`, `.internal`, private, link-local or bare hostnames (a trailing dot makes no difference), redirects refused, a request timeout and a response size cap. The Access URL carries credentials, so it is encrypted at rest, moved into an `Authorization` header for requests (never left in a URL), never logged, never returned by the API and never written to the audit log (`setupToken` and `accessUrl` are in the log redaction list). When SimpleFIN refuses a request, Pond shows its status and a cleaned copy of its answer (markup, web addresses and control characters removed, at most 200 characters), so an answer that echoes the Access URL can't put credentials on screen. The checks look at the name only: a public name that points to a private address passes, and the requests go only to addresses an administrator supplies (redirects are refused and replies are never shown beyond the cleaned error text). Checking the resolved address would add code to an administrator-only path, so it is left out. Requests to one Access URL are limited to 12 manual or 20 scheduled in 24 hours.

## Updates

Today Pond is updated by building from source (`install.md`). **Pond takes a safety copy by itself before running new migrations.** Safety copies are not backups.

**Releases (M9b):** a version tag starts a workflow that builds each architecture on its own kind of machine, runs the release gate on both, publishes to GitHub's registry and signs the image with cosign, using the workflow's identity (no signing key exists). The workflow refuses a tag that isn't `major.minor.patch`, doesn't match `package.json`, or isn't on `main`, and its actions are pinned to exact commits. The update page shows how to check the signature; **the update command doesn't check it automatically.**

**Update check:** once a day (production only, off with `POND_UPDATE_CHECK=false`) Pond asks GitHub for the latest release. The request carries only the name "Pond", but **GitHub sees the home's IP address.** Only the version number is read from the answer, and it must be a plain `major.minor.patch`; the release-notes link is built by Pond. A failed check is silent. Only administrators can read the result (`GET /api/update`). Pond never updates itself.
