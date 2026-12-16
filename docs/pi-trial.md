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

**Can't be done yet:** `0.9.0` is the only release, so there is nothing to update to. Until there is a second one, repeat the update from `install.md` between two commits that change the database, as already done on 2026-11-27 and 2026-11-28.

## 10. Security review

Not a Pi task. It is a read of the whole app against `security.md`, fixing or noting each difference. It can be done any time and is worth doing **before** the Pi trial, since some findings would change what to test.

## Order that works

Item 1, then 2, then 3, 5, 4, then 8 and 8b. Do 10 beforehand. Items 7 and 9 wait on time and on a release.

## Results

| Item | Date | Result | Notes |
|---|---|---|---|
| 1 Install from the page | | | |
| 2 HTTPS, computer | | | |
| 2 HTTPS, phone | | | |
| 3 Backup cost (8 GB) | | | |
| 3 Backup cost (4 GB) | | | |
| 4 Restore, same Pi | | | |
| 4 Restore, fresh Pi | | | |
| 5 USB drive | | | |
| 7 SimpleFIN over a week | | | |
| 8 Power cuts | | | |
| 8b 20,000-row CSV import | | | |
| 9 Update between releases | | | |
| 10 Security review | | | |
