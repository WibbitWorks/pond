# Real-Pi trial: how to run it

This is the working copy of the checklist in `ship-design.md` ("Before 1.0.0, on a real Pi"). Run it with **made-up data only** and keep real bank details off the Pi. Write each result in the table at the end, then move the results into `ship-design.md` and `install.md` ("What has been tried").

**Keep the public repository clean:** don't put the Pi's name, its username, its addresses, or logs that show them in any file here. Write "the Pi", "a computer", "a phone".

**One rule for every step:** do exactly what `install.md` says and nothing else. If you have to work something out yourself, the page is wrong: write down what was missing.

## What to bring

- A Pi you can wipe, with its drive, and a second USB drive for item 5 (anything you can reformat).
- A computer and a phone on the same network. Say which phone (iPhone or Android) and which browser.
- A watch or phone clock, for timings.

## 1. Install from the page alone, on a fresh Pi

1. Write Raspberry Pi OS (64-bit) to the drive. Don't install anything extra.
2. Follow `install.md` from step 1 to step 9, in order, without looking at any other file or at earlier notes.
3. Write down **every** moment you got stuck, guessed, or had to look something up, with the step number.

**Pass when:** Pond is healthy, you created the account, and a first backup succeeded, using only the page.
**Record:** the Pi model and memory, the time it took, each stumble, and the exact wording that confused you.

## 2. HTTPS from a computer and a phone

For each device and browser, follow step 7 of `install.md`, then open Pond.

**Pass when:** the page opens with a padlock and no warning.
**Record, per device:** device, system version, browser, whether there was a warning, and the exact steps you used if the page's steps didn't match what you saw. This also settles the unconfirmed Android and Firefox steps.

## 3. Backup cost, at the current passphrase strength

1. Put a realistic amount of **made-up** data in: a few thousand transactions (use CSV import) and a few documents.
2. From another computer, check the health address about four times a second while a backup runs, and note the slowest answer. On the Pi, watch the server's memory (`docker stats --no-stream` may show nothing on some Pis; if so, sample `ps` for the server process).
3. Do it twice: one manual backup, one scheduled.

**Pass when:** Pond stays up, and the slowest answer and the highest memory are written down.
**Record:** database size, backup size, slowest answer, highest memory, time taken. Do this on a 4 GB Pi too if you have one: that is the smallest Pi `scope-v1.md` promises.

## 4. Restore

1. **Same Pi:** restore from Settings → Backups. Check that Pond restarts by itself and that a change made after the backup is gone.
2. **A fresh Pi (or a freshly erased one):** follow "Restore onto a new Pond" in `install.md` with the backup file and passphrase. Don't create an account first.

**Pass when:** both finish with the data you expect, and the page's steps were enough.
**Record:** time from pressing Restore to "A backup was restored", and anything the page left out (the new certificate, the folder marker).

## 5. A USB drive

1. Set up the drive from step 4 of `install.md`. Make a backup to it.
2. **Unplug it, then make another backup.** The backup must fail loudly: an error on screen and a warning, not silence. Plug it back in and follow what the warning says.
3. Reboot the Pi with the drive in. Pond and Caddy must start, and the drive must be mounted before Pond uses it.
4. Reboot with the drive **out**. Pond must start and warn; it must not write backups to the Pi's own drive by mistake.

**Record:** each result, and whether the folder marker behaved as `install.md` says.

## 6. (Dropped: online backups were removed.)

## 7. SimpleFIN limits

Largely answered on 2026-12-01 with a real account, on a Mac, with the results not kept in this repository: SimpleFIN expects about 24 requests a day, recommends at most 45 days a request (and said so in a warning), and one login can hold several banks. Pond now stays inside those (the setup design). **Not needed on the Pi.** What remains is time: use the real account for a week on a computer you trust and confirm the daily budget never gets in the way, and that a bank added later appears at the next sync.

## 8. Cutting the power

Only after items 1 to 5 have passed, and with a recent backup copied off the Pi.

1. **Pond running, idle:** pull the power. Start the Pi. Pond must come back healthy with its data.
2. **Pond running, during a backup:** pull the power. After the restart, there must be no half-written backup file counted as good, and the next backup must succeed.
3. **During a restore:** pull the power at about half the usual time. Start the Pi. Pond must either come back with the old data or finish the restore; it must not come back empty or broken.

**Record:** each result and the Pi's log lines about it. If item 3 goes wrong, that is a release blocker.

## 8b. A big CSV import

From the CSV import review (C3): a file at the limit commits 20,000 rows in one database step, then runs the rules and events for each row, on the thread that serves everyone. With a made-up file of 20,000 rows (a date, a description and an amount each; nothing real), preview it and import it on the Pi, and note how long Pond stops answering. A few seconds is fine; a minute is not, and would mean lowering the row limit or doing the work in pieces. Use a throwaway account.

## 9. Update between releases

Update from one `0.9` release to the next, following `install.md`. An update that changes the database was tried from source on 2026-11-27 and 2026-11-28.

## 10. Security review

Not a Pi task. It is a read of the whole app against `security.md`, fixing or noting each difference. It can be done any time and is worth doing **before** the Pi trial, since some findings would change what to test.

## Order that works

Item 1, then 2, then 3, 5, 4, then 8 and 8b. Do 10 beforehand. Items 7 and 9 wait on time and on a release.

## Results

| Item | Date | Result | Notes |
|---|---|---|---|
| 1 Install from the page | 2026-12-16 | Passed, but not a fresh Pi | The earlier Pond was removed and the published `0.9.0` installed; Docker and Git were already there. First backup went to a second USB drive. Time not recorded. Unclear: step 4, "Create the place it appears"; step 4, the restart command shown before Pond is started; step 7, that the Mac command is run on the Mac, not the Pi |
| 2 HTTPS, computer | 2026-12-16 | Passed | A Mac: padlock, no warning. Browser and system version not recorded |
| 2 HTTPS, phone | 2026-12-16 | Passed | An iPhone, after installing the certificate and turning on full trust for it, following the steps in `install.md`: no warning. Before that, the warning appeared and could be clicked through. System version and browser not recorded |
| 3 Backup cost (8 GB) | 2026-12-16 | Passed | 5,000 made-up transactions, 2 Spaces, a 1 MB PDF and a 2 MB JPEG; backup 7.1 MB, a few seconds. Slowest health response: 2.9 s manual and 2.9 s scheduled. Highest server memory: 409 MB and 411 MB. Database size not recorded. Timed from a Mac with `curl -4` (without it, looking up the `.local` name added 5 s) |
| 3 Backup cost (4 GB) | 2026-12-16 | Not tried: accepted | No 4 GB Pi available. Accepted by the owner: the highest server memory on the 8 GB Pi was 411 MB |
| 4 Restore, same Pi | 2026-12-16 | Passed | From a downloaded backup. A change made after it was gone and the data came back. Time not recorded |
| 4 Restore, fresh Pi | 2026-12-16 | Passed, on an erased Pond, not a fresh Pi | Data volume removed (certificate kept), then restored from the first-run screen with no account; everything came back. The new-certificate step was therefore not tried. About 5 s from stopping to "A backup was restored" (from the log) |
| 5 USB drive | 2026-12-16 | Passed | A second USB drive, ext4. Unplugged: the backup failed with "The backup folder's marker is missing" and Settings warned. Plugged back in, then `mount -a` and a restart: the warning cleared without pressing anything and a backup worked. Reboot with the drive in: it mounted and Pond was healthy. Reboot with it out: Pond was healthy and warned, the backup failed, and nothing was written to the Pi's own drive. The marker file behaved as `install.md` says. Found: in dark mode the warning's "Reconnect the folder" button shows no label. Fixed in `0.9.3` and seen on the Pi: the label is easy to read in dark mode |
| 7 SimpleFIN over a week | 2026-12-16 | No limit problems seen | Real accounts connected for a while, not in active use. The only issue: one bank keeps needing to be reauthorized, which it also does with other apps. Whether a bank added later appears at the next sync is not recorded |
| 8 Power cuts | 2026-12-16 | **All three passed.** Restore cut failed on `0.9.1`, passed on `0.9.2`; during-backup and idle passed on `0.9.3` | On `0.9.1`, power pulled about 3 s into a restore. Pond then restarted over and over: "Master key at /data/keys/master.key must be exactly 32 bytes". The restored key, and the key in the safety copy just made, were 0 bytes; the old data was intact and came back after the restore was marked to roll back. Cause: restore did not flush files to disk before moving them into place. On `0.9.2` (one run, plug pulled about 3 s after Restore): Pond came back healthy, the restore finished after booting, both Spaces were there and both documents opened. During a backup on `0.9.3` (forced reset 3 s after a command, Back up pressed at once; the Pi then did not come back until unplugged): Pond came back with its data, no partial or cut-off backup file was on the drive, and the next backup succeeded. Idle on `0.9.3`: power pulled and restored; `pond` was healthy and everything was there |
| 8b 20,000-row CSV import | 2026-12-16 | **Failed on `0.9.0`, passed on `0.9.3`** | Pond stopped answering for several minutes (about 3 to 4, not timed). Reloading the page spun; stopping it showed "Can't reach Pond". On a Mac the same import takes 9.8 s (5,000 rows: 2.4 s), so the time grows with the row count. **Afterwards the Transactions page stayed on "Loading items".** Cause: with two Spaces, the list query searches all of a Space's splits for each of the other Space's transactions (7 s on a Mac with 20,000 and 5,000; 0.003 s for the count when it searches by transaction). **The slow list is fixed in `0.9.1`** and opened almost at once on the Pi. Import fix written 2026-12-16 (on a Mac, the longest pause went from about 10 s to 0.6 s); on `0.9.3` on the Pi the import took about a minute and Pond kept loading pages meanwhile |
| 9 Update between releases | 2026-12-16 | Passed | `0.9.0` to `0.9.1` with published images, following `install.md`; data kept. No database change in this update. Signature check not tried. The update notice can't be tested with `0.9.x`: Pond ignores pre-releases |
| 10 Security review | 2026-12-04 | Done, with gaps | Recorded in `security-review.md`: no high or medium problem left open. Not covered: Argon2 timing on a Pi, attacks through Caddy or by flooding, and an image scan |
