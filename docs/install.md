# Install Pond on a Raspberry Pi

This takes you from a blank drive to your first backup. It also covers updating, forgotten passwords and getting your data back after a failure.

> **Keep your own backups.** Pond holds your household's money records; make a backup and practise restoring it before you rely on it. Parts of this page haven't been tried on every kind of hardware; [what has been tried](#what-has-been-tried) is listed at the end.

You'll type some commands. Where a command has `<something in angle brackets>`, replace it, brackets and all, with your own value. This page assumes your Pi is named `pond`.

## Before you start

**You need:**

- A Raspberry Pi 4 or newer with at least 4 GB of memory, and its power supply.
- A drive for the system. **We recommend a USB SSD** over an SD card: SD cards wear out, and Pond writes to its database often.
- Somewhere for backups, ideally a second drive.
- A home network, and another computer on it.
- An authenticator app on your phone, such as the one in your password manager.

**A good drive isn't a backup.** Any drive can fail, and a backup kept in your home won't survive a fire or theft.

**Give Pond a Pi of its own if you can.** Any other software there that can control Docker or act as an administrator, such as an automation or build agent, can read all of Pond's data and keys. It could also take the private key of Pond's certificate (see [step 7](#7-trust-ponds-certificate)).

**Keep Pond at home.** Never forward any port from your router to the Pi. Many homes also give each device a public IPv6 address, so check that your router **blocks incoming IPv6 connections** too.

## 1. Set up the Pi

Use [Raspberry Pi Imager](https://www.raspberrypi.com/documentation/computers/imager.html) on your computer to write **Raspberry Pi OS (64-bit)** to the drive. The "Lite" version, without a desktop, is enough. In Imager's customisation settings:

| Setting | What to enter |
|---|---|
| Hostname | `pond` |
| Localisation | Your time zone |
| User | A username and a strong password |
| Wi-Fi | Your network, unless you'll use a cable |
| Remote access | Turn on SSH |

To start from a USB drive, your Pi's boot order may need changing. See [Raspberry Pi's boot order setting](https://www.raspberrypi.com/documentation/computers/configuration.html).

Start the Pi, wait a few minutes, then connect from your computer:

```bash
ssh <your-username>@pond.local
```

If `pond.local` isn't found, find the Pi's IP address in your router and use that instead.

Update it and check that it's 64-bit:

```bash
sudo apt update && sudo apt full-upgrade -y && uname -m
```

The last line must be `aarch64`.

## 2. Install Docker and Git

For 64-bit Raspberry Pi OS, Docker says to use [its instructions for Debian](https://docs.docker.com/engine/install/debian/). **Follow that page** if it differs from the commands here, which were copied from it on 2026-11-28.

Add Docker's software source:

```bash
sudo apt update
sudo apt install ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
```

```bash
sudo tee /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/debian
Suites: $(. /etc/os-release && echo "$VERSION_CODENAME")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
```

Install Docker and Git, and test Docker:

```bash
sudo apt update && sudo apt install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin git
```

```bash
sudo docker run hello-world
```

To use Docker without `sudo`, add yourself to its group:

```bash
sudo usermod -aG docker $USER
```

**The `docker` group is as powerful as the administrator.** Only add accounts you'd trust with everything on the Pi.

Disconnect (`exit`) and connect again so the change takes effect.

## 3. Download Pond

```bash
git clone https://github.com/WibbitWorks/pond.git ~/pond && cd ~/pond && git checkout "$(git tag --list '[0-9]*.[0-9]*.[0-9]*' --sort=-v:refname | grep -v -- - | head -1)" && cd deploy
```

This downloads the setup files and switches to the newest release, so they match the Pond you install.

Check that the ports Pond uses are free:

```bash
sudo ss -ltn
```

If nothing in the list ends in `:80` or `:443`, you can keep the usual ports. Otherwise see [Using other ports](#using-other-ports).

## 4. Choose where backups go

Pond runs as user number **1000**, which must be able to write to the backup folder. On a new Pi, the account you created is normally 1000 (check with `id -u`).

Pick **one** of these.

### A folder on the Pi's own drive (for trying Pond)

```bash
sudo install -d -o 1000 -g 1000 -m 700 /srv/pond-backups
```

Your backup folder is `/srv/pond-backups`. **These backups are lost if this drive fails.**

### A second USB drive (recommended)

> After setting it up, test it as described below.

Use a drive formatted as **ext4**. Drives sold for computers are usually exFAT or NTFS, which can't give the folder to user 1000. Note that **Macs and Windows computers normally can't read ext4**; [getting your data back](#get-your-data-back-after-a-failure) explains what to do.

Plug the drive in and find it:

```bash
sudo lsblk -o NAME,SIZE,FSTYPE,LABEL,MODEL,MOUNTPOINT
```

Find the backup drive by its size and model. It's usually a name such as `sdb1`. A drive with `/` or `/boot/firmware` in the last column is your system drive.

> **Formatting erases everything on the drive.** Check the name twice. Choosing the wrong one can destroy your system.

```bash
sudo mkfs.ext4 -L pond-backups /dev/<name, such as sdb1>
```

Get its ID:

```bash
sudo blkid /dev/<the same name>
```

Make an empty folder where the drive's files will show up, then open the file that lists the drives to connect when the Pi starts:

```bash
sudo mkdir -p /mnt/pond-backups && sudo nano /etc/fstab
```

Add this as a new last line, using the `UUID` that `blkid` showed (without quotes). `nofail` lets the Pi start without the drive:

```
UUID=<the ID> /mnt/pond-backups ext4 defaults,nofail,x-systemd.device-timeout=30 0 0
```

Save, connect the drive and give it to user 1000:

```bash
sudo systemctl daemon-reload && sudo mount -a && sudo chown 1000:1000 /mnt/pond-backups && sudo chmod 700 /mnt/pond-backups && findmnt /mnt/pond-backups
```

The last part must show your drive. Your backup folder is **`/mnt/pond-backups`**. Use that folder itself, **not a folder inside it**: it still exists when the drive is missing, so Pond can start. Pond keeps a marker file on the drive, and refuses to back up when it can't find it, instead of quietly filling the system drive.

If the drive is ever unplugged and plugged back in, see "Pond says the backup folder's marker is missing" under [If something goes wrong](#if-something-goes-wrong).

**Test it** after step 8: restart the Pi and make a backup. Then run `sudo umount /mnt/pond-backups`, unplug the drive, restart Pond and try again. **The backup must fail with an error.** Always unmount before unplugging.

## 5. Enter your settings

```bash
cd ~/pond/deploy && cp -n .env.example .env && nano .env
```

| Setting | What to enter |
|---|---|
| `POND_ADDRESS` | `pond.local`, or the name of your Pi followed by `.local`. No `https://` and no port |
| `POND_TIMEZONE` | Your time zone, such as `America/Chicago`. `timedatectl` shows the Pi's. It sets bank dates and backup times |
| `POND_BACKUP_FOLDER` | The folder from step 4 |
| `POND_VERSION` | Leave it at `1`. It follows the newest 1.x release |

Leave the other settings as they are. Save with Ctrl+O and Enter, then leave with Ctrl+X.

**If some devices can't find `.local` names,** use the Pi's IP address (like `192.168.1.20`) as `POND_ADDRESS`, and set your router to always give the Pi that address. Use that address wherever this page says `pond.local`. Pond answers to one address at a time.

## 6. Start Pond

```bash
docker compose config -q && docker compose up -d
```

The first time, this downloads Pond and Caddy, which takes a few minutes. Wait a minute more, then check:

```bash
docker compose ps
```

`pond` should say **healthy** and `caddy` should be running. If not, see [If something goes wrong](#if-something-goes-wrong).

> **Create your account right away (step 8).** Until the first account exists, **anyone on your network who opens Pond can claim it.**

Pond starts again by itself when the Pi restarts.

## 7. Trust Pond's certificate

Pond uses HTTPS with a certificate from a small certificate authority that runs on your Pi. Your devices don't know it yet, so they show a warning until you tell each one to trust it.

> **What trusting it means.** You're letting your Pi vouch for **any website** on that device, not only Pond. Its private key stays on the Pi, but anyone who takes that key could create certificates your device accepts for other sites. Only trust it if you trust everyone and everything with access to your Pi.

If you'd rather not, you can accept your browser's warning for Pond's address instead. Then you lose the browser's protection against something on your network posing as Pond.

### From Pond itself

Open Pond on the device, accept the browser's warning this once, and choose **Set up this device** on the sign-in page (or **Set up a phone or computer** in the account menu). The page has a button to get the certificate, the steps for that device, and a code to check.

**Check the code.** A download made before the device trusts Pond could be swapped by someone on your network. Compare the code the new device shows for the certificate with the code on the same page opened on a computer that already trusts Pond, or with the Pi's own:

```bash
cd ~/pond/deploy && docker compose exec caddy cat /data/caddy/pki/authorities/local/root.crt | openssl x509 -noout -fingerprint -sha256
```

If they differ, don't trust it. If no computer trusts Pond yet, set up the first one by copying the file, below.

### Copy the file from the Pi

On the Pi:

```bash
cd ~/pond/deploy && docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ~/pond-root.crt && sha256sum ~/pond-root.crt
```

This copies only the public certificate. Now open a **second terminal window on your own computer**, one that isn't connected to the Pi. Run the rest of step 7 there:

```bash
scp <your-username>@pond.local:pond-root.crt .
```

Check that your copy is identical. The long code must match the Pi's. If it doesn't, don't use the file.

| Computer | Command |
|---|---|
| Mac | `shasum -a 256 pond-root.crt` |
| Windows (PowerShell) | `Get-FileHash pond-root.crt` (capital letters are fine) |
| Linux | `sha256sum pond-root.crt` |

### Mac

In that window on your Mac, not on the Pi (the Pi answers `security: command not found`):

```bash
security add-trusted-cert -r trustRoot -p ssl -k ~/Library/Keychains/login.keychain-db pond-root.crt
```

This trusts it for secure websites, for your user account. You can see and change this in [Keychain Access](https://support.apple.com/guide/keychain-access/change-the-trust-settings-of-a-certificate-kyca11871/mac), under a name starting **Caddy Local Authority**.

**To undo it:** run `security remove-trusted-cert pond-root.crt`, then delete that certificate in Keychain Access.

### Windows

In PowerShell, in the folder holding the file ([Microsoft's instructions](https://learn.microsoft.com/en-us/powershell/module/pki/import-certificate)):

```powershell
Import-Certificate -FilePath .\pond-root.crt -CertStoreLocation Cert:\CurrentUser\Root
```

This trusts it for your Windows account. **To undo it:** `certutil -user -delstore Root "<the certificate's full name>"`. The name starts with **Caddy Local Authority**.

### iPhone and iPad

1. Get `pond-root.crt` onto the device: [from Pond itself](#from-pond-itself) in Safari, or send the copied file by email or AirDrop. (Apple's help mentions email and websites; AirDrop wasn't checked.)
2. Open it, then in **Settings** tap **Profile Downloaded**, then **Install** ([Apple's instructions](https://support.apple.com/en-us/102400)). Apple deletes a downloaded profile that isn't installed within 8 minutes. With Stolen Device Protection on, you may need to do this at a familiar location.
3. Go to **Settings → General → About → Certificate Trust Settings** and turn on full trust for it ([Apple's instructions](https://support.apple.com/en-us/102390)). **The certificate doesn't work for websites until you do this.**

**To undo it:** look for its profile under **Settings → General → VPN & Device Management** and remove it. (This step wasn't checked against Apple's help.)

### Android

**These steps aren't confirmed.** Menus differ between phones, and [Google's help](https://support.google.com/pixelphone/answer/2844832) only describes Wi-Fi certificates. Copy the file to the phone, search Settings for **CA certificate**, and choose to install one. The phone will warn you. If you can't find it, use the browser warning instead.

### Firefox

Firefox may keep its own list of trusted certificates. If it still warns after you've trusted the certificate on the computer, check Firefox's certificate settings. **These steps aren't confirmed.**

## 8. Create your account

Open **`https://pond.local`**. You should see **Set up Pond**.

- **If you see a sign-in page and you haven't made an account,** someone else got there first. [Erase it](#erase-pond-and-start-over) and start again.

Enter your name, a username and a password of at least 12 characters that you don't use anywhere else. Scan the QR code with your authenticator app and enter the 6-digit code. **Save your password and the recovery codes** in your password manager. The codes are shown only once, and each works once if you lose your phone.

## 9. Make your first backup

On the **Backups** page (in the sidebar):

1. Select **Set passphrase**. **If you lose this passphrase, your backups can't be opened,** and no one can recover it. Save it somewhere that isn't the Pi.
2. Turn on **Save backups to the backup folder**.
3. Turn on **Back up automatically** and choose how often, then select **Save**.
4. Select **Back up to the folder** and check that it succeeds.

On the Pi, you should see a file ending in `.pond`:

```bash
ls -lh <your backup folder>
```

**Also keep a copy away from home.** Now and then, select **Download a backup** and put the file somewhere else, such as cloud storage or a drive you keep elsewhere. It's already encrypted.

Pond warns administrators if scheduled backups fail or fall behind. **Practise getting your data back** before you rely on it.

## Update Pond

Updating pauses Pond briefly.

Administrators see "Pond 1.2.0 is available" at the top of Pond. Pond never updates itself.

1. In Pond, make a backup (**Back up to the folder** or **Download a backup**). **Going back to an older version isn't supported** once the database has changed.
2. On the Pi, get the new setup files. Replace `1.2.0` with the version in the notice, or in [the releases list](https://github.com/WibbitWorks/pond/releases):

```bash
cd ~/pond && git status --short && git fetch --tags --force && git checkout 1.2.0
```

If `git status` lists changed files or the download fails, stop and find out why before continuing. Your `.env` doesn't show up; it's yours and is left alone.

3. **Check the image's signature** (recommended). **The update command doesn't check it for you.** It needs [cosign](https://docs.sigstore.dev/cosign/system_config/installation/). It proves the image was built by Pond's release workflow on GitHub:

```bash
cosign verify \
  --certificate-identity-regexp '^https://github\.com/WibbitWorks/pond/\.github/workflows/release\.yml@refs/tags/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  ghcr.io/wibbitworks/pond:1.2.0
```

It must finish without an error. If it fails, don't update, and tell the project.

4. Download the new image and restart Pond. **If you installed a test release (`0.9.x`),** first change `POND_VERSION` in `.env` to `1`:

```bash
cd ~/pond/deploy && docker compose pull && docker compose up -d
```

5. After a minute, check that `docker compose ps` shows `pond` as **healthy**, and sign in.

`.env` has `POND_VERSION=1`, which follows the newest 1.x release: `docker compose pull` never moves you to a new major version by itself. To stay on one exact release, name it there instead, such as `1.0.0`. To turn off the daily "is there a newer release" check, set `POND_UPDATE_CHECK=false` in `.env`. That check sends only the name "Pond", but **GitHub sees your home's IP address.**

**To build Pond from the source on the Pi instead** (for example to try an unreleased change), add `:compose.build.yml` to the `COMPOSE_FILE` line in `.env`, then use `docker compose up -d --build`.

You don't run anything extra for database changes: Pond makes them as it starts, after saving a safety copy. Safety copies stay on the Pi's system drive and **aren't a replacement for your backups.**

**Don't run `docker compose down -v`.** The `-v` deletes your data and your certificate.

## Forgotten password or lost phone

If you have a recovery code, use it in place of the authenticator code. Otherwise, on the Pi:

```bash
cd ~/pond/deploy && docker compose exec pond pond admin reset-password <username>
```

If you also lost your authenticator, add `--remove-2fa` to the end. The command shows a temporary password once and signs that person out everywhere. Sign in and change it in Settings. An administrator whose authenticator was removed sets it up again.

Anyone who can run commands on the Pi can do this, so protect your Pi's password.

## Get your data back after a failure

You need **a backup file** and **its passphrase**. After restoring, you sign in with the accounts and authenticator you had when that backup was made.

### Find your backup

A downloaded copy is ready to use. A backup on a USB drive formatted as ext4 normally **can't be read by a Mac or Windows computer.** Connect the drive to a working Pi (such as your new one), mount it, and copy the file from there:

```bash
sudo lsblk -o NAME,SIZE,FSTYPE,LABEL
sudo mkdir -p /mnt/old-backups && sudo mount -o ro /dev/<name> /mnt/old-backups
sudo cp /mnt/old-backups/<the newest .pond file> ~/ && sudo chown $USER ~/*.pond
sudo umount /mnt/old-backups
```

Mounting with `ro` means nothing on the old drive can be changed. **Don't format it.** Then, on your computer:

```bash
scp "<your-username>@pond.local:<the file name>.pond" .
```

### Restore onto a new Pond

1. Follow steps 1 to 6 on the new drive or Pi. If you reuse your old backup drive, **don't format it.** Add it to `/etc/fstab` and mount it, without running `mkfs.ext4` or changing its files.
2. **The new Pi has a new certificate.** On each device, remove trust in the old one and repeat step 7.
3. Open Pond. On **Set up Pond**, choose **Restore from a backup**. Don't create an account.
4. Choose the file, enter the backup passphrase and select **Check this backup**. Look over what it contains, tick the box and select **Restore**. Pond restarts by itself.
5. Sign in. On the **Backups** page, if Pond says its marker is missing from the folder, select **Reconnect the folder**. Then make a new backup.

Do this soon after starting the new Pond: until it's restored, anyone on your network could claim it.

Pond accepts backup files up to 2 GB. A backup made by a newer Pond is refused: update Pond first.

### Restore on a Pond that's still working

On the **Backups** page, under **Restore**, select **Restore from a backup**. Pick a backup from your backup folder in the list, or choose a file from your computer. Enter the passphrase it was made with. **This replaces everything in Pond.** Pond keeps a safety copy of what it had.

## Erase Pond and start over

**This permanently deletes everything in Pond on this Pi,** including its safety copies. Files in your backup folder and your certificate stay.

```bash
cd ~/pond/deploy && docker compose down && docker volume rm pond-home_pond-data && docker compose up -d
```

## Other settings

After changing `.env`, apply it with `docker compose up -d`.

### Using other ports

To use another port for HTTPS, such as 8443:

1. Set `POND_HTTPS_PORT=8443`.
2. Delete `:compose.http-redirect.yml` from the `COMPOSE_FILE` line. The port 80 redirect only works with HTTPS on 443.

Pond is then at `https://pond.local:8443`. To keep HTTPS on 443 but leave port 80 free, do only step 2. Typing the address without `https://` still redirects when you include the HTTPS port.

### Sharing the Pi with other web apps

- **Sign-in cookies aren't separated by port.** Your browser sends Pond's sign-in cookie to **any other HTTPS app at the same name.** Share a name only with apps you trust, or give Pond its own.
- Reaching Pond under a path, such as `pond.local/pond`, isn't supported.

### Always HTTPS (HSTS)

`POND_HSTS=true` tells browsers to use only HTTPS for Pond's name, which protects the first visit after that from being redirected by someone else. **It applies to every port on that name,** so an app that uses plain HTTP there would stop opening. Turn it on only if Pond is the only web app on that name, or all of them use HTTPS. Turning it off later doesn't take effect right away: browsers can remember it for up to a year. It does nothing with an IP address.

## If something goes wrong

Look at what each part reports:

```bash
cd ~/pond/deploy && docker compose ps && docker compose logs --tail 30 caddy && docker compose logs --tail 30 pond
```

Logs include network addresses on your home network. Look them over before sharing them, and never share `.env`, backup files, passwords or recovery codes.

| What you see | What to check |
|---|---|
| Compose says to set something in `.env` | That setting is empty (step 5) |
| "bind source path does not exist" | `POND_BACKUP_FOLDER` is mistyped or missing (step 4) |
| `caddy` keeps restarting | Its log says which setting to fix |
| "port is already allocated" | Another program uses 80 or 443. See [Using other ports](#using-other-ports) |
| The page doesn't open | Try the Pi's IP address to see if `.local` names are the problem. If so, set `POND_ADDRESS` to that address (step 5) |
| Certificate warning | Step 7 on that device. On iPhone, check the full-trust switch |
| A code from your authenticator is refused | Use the entry named for this Pond's address, and check the Pi's clock with `timedatectl` |
| "Too many attempts" | Wait. The wait grows with repeated failures, up to 15 minutes |
| Pond says the backup folder's marker is missing | Pond may not see a drive that connects after it starts. Check the drive is connected, run `sudo mount -a && cd ~/pond/deploy && docker compose restart pond`, then select **Reconnect the folder** only if you're sure it's the right drive |
| Pond keeps restarting | The log's last lines say which `.env` setting is wrong, such as a mistyped `POND_TIMEZONE` (`America/Chicago`, not `American/Chicago`). Fix it, then run `docker compose up -d` |

## What has been tried

As of 2026-12-16, by one person with made-up data on a Raspberry Pi with 8 GB of memory, using the published test releases `0.9.0` to `0.9.3` (details in [`pi-trial.md`](pi-trial.md)):

- **Worked:** installing from this page on a Pi that already had Docker and Git; HTTPS without a warning on a Mac and an iPhone; a second USB drive, including unplugging it and restarting without it; backup and restore, including onto an emptied Pond; updating between releases; cutting the power while idle, during a backup and during a restore; importing 20,000 rows.
- **Not yet tried:** a brand-new Pi, including installing Docker on it; restoring onto a different Pi; a 4 GB Pi; trusting the certificate on Windows, iPad, Android or Firefox; using an IP address or another port; checking the image's signature by hand; the update notice.

Bank sync has been used with real accounts for a while, outside these tests, without reaching SimpleFIN's request limits.
