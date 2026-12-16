/**
 * bootDatabase(paths): a restore that was swapped into place is only kept if it is usable.
 * A power cut can leave restored files empty (seen on a Raspberry Pi), so real SQLite files in a
 * temp folder stand in for an install.
 */
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDb, runMigrations } from '../db/index.js'
import { tempDir, writeTree } from '../testing/backupWorld.js'
import { bootDatabase } from './boot.js'
import { backupPaths } from './paths.js'
import { applyPendingRestore, readJournalFile, stagingDir, writeJournal } from './swap.js'

const made: string[] = []
afterEach(async () => {
  for (const d of made.splice(0)) await fs.rm(d, { recursive: true, force: true })
})

/** A migrated database that can be told apart by one marker table. */
function makeDb(file: string, marker: string) {
  const db = openDb(file)
  runMigrations(db)
  db.sqlite.exec(`CREATE TABLE marker_${marker} (x)`)
  db.sqlite.close()
}

const OLD_KEY = randomBytes(32)
const NEW_KEY = randomBytes(32)

/** An install with a restore already swapped in; `damage` spoils what was restored. */
async function swapped(damage: { key?: Buffer; database?: Buffer } = {}) {
  const dir = await tempDir()
  made.push(dir)
  const paths = backupPaths(dir)
  await writeTree(dir, { 'keys/master.key': OLD_KEY })
  makeDb(paths.dbPath, 'old')

  const staged = stagingDir(paths, 'r1')
  await writeTree(staged, { 'keys/master.key': damage.key ?? NEW_KEY, 'files/pad/s/1': 'file' })
  if (damage.database) await writeTree(staged, { 'pond.db': damage.database })
  else makeDb(path.join(staged, 'pond.db'), 'new')

  writeJournal(paths, { state: 'ready', id: 'r1', backupCreatedAt: 'then', requestedBy: null })
  applyPendingRestore(paths)
  return paths
}

const marker = (db: { sqlite: { prepare(sql: string): { all(): unknown[] } } }) =>
  db.sqlite.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'marker_%'").all()

describe('bootDatabase(paths) after a swapped restore', () => {
  /**
   * Inputs:   a restored database and 32-byte key
   * Expected: the restore stands, with the new data and key
   */
  it('keeps a usable restore', async () => {
    const paths = await swapped()
    const booted = await bootDatabase(paths)
    expect(booted.restore.kind).toBe('swapped')
    expect(marker(booted.db)).toEqual([{ name: 'marker_new' }])
    expect((await fs.readFile(paths.keyPath)).equals(NEW_KEY)).toBe(true)
    booted.db.sqlite.close()
  })

  /**
   * Inputs:   a restored key of 0 bytes; a restored database of 0 bytes; both damaged databases
   *           of zeros, as a power cut can leave them
   * Expected: the old database and key are put back, and the journal is gone
   */
  it.each([
    ['an empty key', { key: Buffer.alloc(0) }],
    ['an empty database', { database: Buffer.alloc(0) }],
    ['a database of zeros', { database: Buffer.alloc(8192) }],
  ])('puts the old data back for %s', async (_name, damage) => {
    const paths = await swapped(damage)
    const booted = await bootDatabase(paths)
    expect(booted.restore.kind).toBe('rolled_back')
    expect(marker(booted.db)).toEqual([{ name: 'marker_old' }])
    expect((await fs.readFile(paths.keyPath)).equals(OLD_KEY)).toBe(true)
    expect(readJournalFile(paths)).toBeNull()
    booted.db.sqlite.close()
  })
})
