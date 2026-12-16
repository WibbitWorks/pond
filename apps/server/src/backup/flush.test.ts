/**
 * Restore and safety copies must be flushed to disk before anything relies on them: renaming a
 * file does not save its contents, so a power cut could leave it empty. These check the order.
 */
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { BACKUP_PASSPHRASE, makeBackup, tempDir, writeTree } from '../testing/backupWorld.js'
import { createFakeBackupDb } from '../testing/fakeBackupDb.js'
import { BackupLock } from './lock.js'
import { backupPaths } from './paths.js'
import { RestoreService } from './restore.js'
import { createSafetyCopies } from './safety.js'
import { journalPath } from './swap.js'

const made: string[] = []
afterEach(async () => {
  for (const d of made.splice(0)) await fs.rm(d, { recursive: true, force: true })
})
const newPaths = async () => {
  const dir = await tempDir()
  made.push(dir)
  return backupPaths(dir)
}

describe('RestoreService.confirm(uploadId, requestedBy)', () => {
  /**
   * Inputs:   a good backup, uploaded and checked, then confirmed; a flush that records its calls
   * Expected: the staged folder holding the database and key is flushed while there is still no
   *           journal, so a restart can never swap in unsaved files
   */
  it('flushes the unpacked backup before marking it ready', async () => {
    const paths = await newPaths()
    const flushed: { dir: string; journal: boolean; key: boolean }[] = []
    const restore = new RestoreService({
      db: createFakeBackupDb(),
      paths,
      lock: new BackupLock(),
      safety: { beforeRestore: async () => 'copy' },
      newId: () => 'r1',
      maxUploadBytes: 1e9,
      shippedPads: () => new Map(),
      freeBytes: async () => 1e12,
      flush: async (dir) => {
        flushed.push({
          dir: path.relative(paths.restoreDir, dir),
          journal: fsSync.existsSync(journalPath(paths)),
          key: fsSync.existsSync(path.join(dir, 'keys', 'master.key')),
        })
      },
    })
    const bytes = await makeBackup()
    const { uploadId } = await restore.receive(Readable.from(bytes), bytes.length)
    await restore.check(uploadId, BACKUP_PASSPHRASE)

    await restore.confirm(uploadId, null)

    expect(flushed).toEqual([{ dir: path.join('staging', 'r1'), journal: false, key: true }])
    expect(fsSync.existsSync(journalPath(paths))).toBe(true)
  })
})

describe('createSafetyCopies(...).beforeRestore()', () => {
  /**
   * Inputs:   a database, key and one file; a flush that records its calls
   * Expected: the unfinished copy (with its key) is flushed before it takes its final name
   */
  it('flushes the copy before giving it its name', async () => {
    const paths = await newPaths()
    await writeTree(paths.dataDir, { 'keys/master.key': 'k'.repeat(32), 'files/pad/s/1': 'x' })
    const flushed: string[] = []
    const safety = createSafetyCopies({
      db: createFakeBackupDb(),
      paths,
      now: () => new Date('2030-01-01T00:00:00Z'),
      flush: async (dir) => {
        expect(fsSync.existsSync(path.join(dir, 'keys', 'master.key'))).toBe(true)
        flushed.push(dir)
      },
    })

    const final = await safety.beforeRestore()

    expect(flushed).toEqual([`${final}.partial`])
  })
})
