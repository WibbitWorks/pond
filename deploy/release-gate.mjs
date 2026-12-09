#!/usr/bin/env node
// The release gate (docs/ship-design.md, "Building and publishing").
//
//   node deploy/release-gate.mjs <image>
//
// Runs against the image that would be shipped, on the architecture it was built for, and exits
// with an error unless every check passes. Uses made-up data only. The release workflow runs it
// once for arm64 and once for amd64; nothing is published unless both pass.
//
//   1. The image's user isn't root, and the running process isn't either.
//   2. A database from every earlier schema version upgrades and keeps its data.
//   3. The container starts as compose runs it (read-only, no extra privileges); /api/health and
//      the web page answer.
//   4. Set up an account, make a backup, change something, restore the backup (Pond restarts
//      itself) and check that the change is gone and the account still signs in.
import { execFileSync } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'

const image = process.argv[2]
if (!image) {
  console.error('Usage: node deploy/release-gate.mjs <image>')
  process.exit(2)
}

const tag = randomBytes(4).toString('hex')
const container = `pond-gate-${tag}`
const volume = `pond-gate-data-${tag}`
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const pass = (what) => console.log(`PASS  ${what}`)

// The restrictions compose puts on the Pond container.
const locked = [
  '--read-only',
  '--tmpfs',
  '/tmp',
  '--cap-drop',
  'ALL',
  '--security-opt',
  'no-new-privileges:true',
]

function check(condition, what) {
  if (!condition) throw new Error(`FAIL  ${what}`)
  pass(what)
}

/** A 6-digit authenticator code (RFC 6238: SHA-1, 30 seconds), so no library is needed here. */
function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const ch of secret.toUpperCase().replace(/[^A-Z2-7]/g, ''))
    bits += alphabet.indexOf(ch).toString(2).padStart(5, '0')
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const h = createHmac('sha1', key).update(counter).digest()
  const o = h[h.length - 1] & 0xf
  const n = (h.readUInt32BE(o) & 0x7fffffff) % 1_000_000
  return String(n).padStart(6, '0')
}

class Browser {
  jar = new Map()
  constructor(base) {
    this.base = base
  }
  async send(method, path, body, raw) {
    const headers = {}
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (cookie) headers.Cookie = cookie
    const csrf = this.jar.get('pond_csrf')
    if (csrf && method !== 'GET') headers['x-csrf-token'] = decodeURIComponent(csrf)
    let payload
    if (raw) {
      headers['Content-Type'] = 'application/octet-stream'
      payload = raw
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
      payload = JSON.stringify(body)
    }
    const res = await fetch(this.base + path, { method, headers, body: payload })
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';')
      const i = pair.indexOf('=')
      const value = pair.slice(i + 1)
      if (value === '' || /expires=Thu, 01 Jan 1970/i.test(c)) this.jar.delete(pair.slice(0, i))
      else this.jar.set(pair.slice(0, i), value)
    }
    return res
  }
  async json(method, path, body) {
    const res = await this.send(method, path, body)
    const data = await res.json().catch(() => ({}))
    return { status: res.status, data }
  }
}

async function waitFor(what, fn, seconds = 120) {
  const end = Date.now() + seconds * 1000
  let last
  while (Date.now() < end) {
    try {
      const v = await fn()
      if (v) return v
    } catch (e) {
      last = e
    }
    await sleep(1000)
  }
  throw new Error(`FAIL  ${what}: gave up after ${seconds}s${last ? ` (${last.message})` : ''}`)
}

async function run() {
  // 1. Not root.
  check(
    docker('inspect', '--format', '{{.Config.User}}', image) === '1000:1000',
    'image is set to run as user 1000',
  )

  // 2. Upgrades from every earlier schema version.
  const upgrades = docker(
    'run',
    '--rm',
    ...locked,
    image,
    'node',
    '--import',
    'tsx',
    'src/db/releaseCheck.ts',
  )
  const lines = upgrades.split('\n').filter(Boolean)
  check(
    lines.length > 0 && lines.every((l) => l.endsWith(': ok')),
    `database upgrades from ${lines.length} earlier schema versions`,
  )

  // 3. Start as compose does, with its data on a new volume.
  docker('volume', 'create', volume)
  docker(
    'run',
    '-d',
    '--name',
    container,
    '--restart',
    'unless-stopped',
    ...locked,
    '-e',
    'POND_TIMEZONE=UTC',
    '-v',
    `${volume}:/data`,
    '-p',
    '127.0.0.1::3210',
    image,
  )
  // Docker picks a new free port each time the container starts, so look it up again every time.
  const pond = new Browser('')
  const findPort = () => {
    const port = docker('port', container, '3210/tcp').split('\n')[0].split(':').pop()
    pond.base = `http://127.0.0.1:${port}`
  }
  findPort()
  await waitFor('Pond starts', async () => (await pond.send('GET', '/api/health')).ok)
  check((await pond.json('GET', '/api/health')).data.status === 'ok', '/api/health answers')
  const page = await pond.send('GET', '/')
  const html = await page.text()
  check(page.ok && html.includes('<div id="app">'), 'the web page loads')
  check(docker('exec', container, 'id', '-u') === '1000', 'the running process is not root')

  // 4. Account, backup, change, restore.
  const username = 'releasegate'
  const password = `Rg-${randomBytes(12).toString('hex')}`
  const passphrase = `gate ${randomBytes(12).toString('hex')}`
  const status = await pond.json('GET', '/api/setup/status')
  check(status.data.setupRequired === true, 'a new install asks for setup')
  const setup = await pond.json('POST', '/api/setup', { username, displayName: 'Gate', password })
  check(setup.status === 201, 'first account is created')
  const enroll = await pond.json('POST', '/api/auth/totp/enroll')
  const confirm = await pond.json('POST', '/api/auth/totp/confirm', {
    code: totp(enroll.data.secret),
  })
  check(confirm.status === 200, 'authenticator is set up')
  const secret = enroll.data.secret

  const reauth = async () =>
    check(
      (await pond.json('POST', '/api/auth/reauth', { password })).status === 200,
      'password re-entered',
    )
  await reauth()
  check(
    (await pond.json('PUT', '/api/backups/passphrase', { passphrase })).status === 200,
    'backup passphrase set',
  )
  check(
    (await pond.json('POST', '/api/spaces', { name: 'Before backup', type: 'personal' })).status ===
      201,
    'a Space is made before the backup',
  )

  const made = await pond.json('POST', '/api/backups/run', { destination: 'download' })
  check(made.status === 200 && made.data.downloadId, 'a backup is made')
  const file = Buffer.from(
    await (await pond.send('GET', `/api/backups/download/${made.data.downloadId}`)).arrayBuffer(),
  )
  check(file.length > 1000, `the backup downloads (${file.length} bytes)`)

  check(
    (await pond.json('POST', '/api/spaces', { name: 'After backup', type: 'personal' })).status ===
      201,
    'a Space is made after the backup',
  )
  const names = async () =>
    (await pond.json('GET', '/api/spaces')).data.spaces?.map((s) => s.name) ?? []
  check((await names()).includes('After backup'), 'both Spaces exist before the restore')

  const startedAt = docker('inspect', '--format', '{{.State.StartedAt}}', container)
  await reauth()
  const up = await pond.send('POST', '/api/backups/restore/upload', undefined, file)
  const uploadId = (await up.json()).uploadId
  check(up.status === 201 && uploadId, 'the backup is uploaded')
  const checked = await pond.json('POST', '/api/backups/restore/check', { uploadId, passphrase })
  check(checked.status === 200, 'the backup is checked with its passphrase')
  const go = await pond.json('POST', '/api/backups/restore/confirm', {
    uploadId,
    replaceEverything: true,
  })
  check(go.status === 202, 'the restore is confirmed')

  await waitFor('Pond restarts itself and is healthy again', async () => {
    if (docker('inspect', '--format', '{{.State.StartedAt}}', container) === startedAt) return false
    findPort()
    return (await pond.send('GET', '/api/health')).ok
  })
  pass('Pond restarted itself after the restore')

  const stale = await pond.json('GET', '/api/auth/me')
  check(stale.status === 401, 'the old sign-in no longer works')
  pond.jar.clear()
  const login = await waitFor(
    'the account signs in again',
    async () => {
      const r = await pond.json('POST', '/api/auth/login', {
        username,
        password,
        code: totp(secret),
      })
      return r.status === 200 ? r : false
    },
    40,
  )
  check(login.status === 200, 'the account signs in again, with its authenticator')
  const after = await names()
  check(
    after.includes('Before backup') && !after.includes('After backup'),
    'the restore brought back the backup and removed the later change',
  )
  check(docker('exec', container, 'id', '-u') === '1000', 'still not root after the restart')
}

let failed = false
try {
  await run()
  console.log('\nRelease gate passed.')
} catch (e) {
  failed = true
  console.error(`\n${e.message}`)
  try {
    console.error('\n--- last log lines ---\n' + docker('logs', '--tail', '40', container))
  } catch {
    // The container may not exist yet.
  }
} finally {
  for (const args of [
    ['rm', '-f', container],
    ['volume', 'rm', '-f', volume],
  ]) {
    try {
      docker(...args)
    } catch {
      // Already gone.
    }
  }
}
process.exit(failed ? 1 : 0)
