# Pond

Self-hosted personal and business finance for your household, by WibbitWorks.

Pond pulls read-only data from your banks through your own SimpleFIN Bridge account and keeps everything on hardware you own, such as a Raspberry Pi. Personal and business finances live side by side in **Spaces**, and features are added through plugins called **LilyPads**.

**Status: in testing. The first test release, 0.9.0, is out.** The core (accounts, transactions, Spaces, bank sync, CSV import, rules, reports, backups) and the Personal Finance and Business Manager apps are built, and Pond can be installed on a Raspberry Pi from a published release or from source. Releases are built and signed by a GitHub workflow, with an update notice for administrators. Still to come: testing on a real Raspberry Pi before version 1.0.0. See [`docs/scope-v1.md`](docs/scope-v1.md) for what's planned and [`docs/ship-design.md`](docs/ship-design.md) for where shipping stands.

## Install

To run Pond on a Raspberry Pi, see [the install guide](docs/install.md). Pond hasn't had a 1.0 release yet, so use made-up data.

## Develop

Requires Node 26+ and pnpm.

```bash
pnpm install
pnpm dev        # server on :3210, web on :5173
pnpm test
pnpm lint && pnpm typecheck
```

Or with Docker: `docker compose -f docker-compose.dev.yml up`. The Docker development copy uses plain HTTP, so it can be opened only from the computer running it.

## Backups and recovery

Set up backups in Settings → Backups. In Docker, mount the drive or share for backups at `/backups`. A backup kept at home won't survive a fire or theft, so also download one now and then and keep it somewhere else. When dependencies change, rebuild the development container:

```bash
docker compose -f docker-compose.dev.yml up -d --build --renew-anon-volumes
```

Forgot a password? Run this on the machine Pond runs on (add `--remove-2fa` for a lost phone). With Docker, put `docker compose -f docker-compose.dev.yml exec pond-dev` in front.

```bash
pnpm --filter @pond/server pond admin reset-password <username>
```

License: AGPL-3.0 (core); MIT (`packages/sdk` and the LilyPad template). The licence file for the core is still to be added. Third-party notices are in `deploy/THIRD_PARTY_NOTICES.md` and travel with the production image.
