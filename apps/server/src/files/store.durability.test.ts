import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createCrypto } from '../crypto/index.js'
import { createDiskFileStore } from './store.js'

// Flushing is recorded instead of done: a test can't cut the power, so it checks what was asked for.
const synced = vi.hoisted(() => [] as { dir: string; saved: boolean }[])
let saved = ''
vi.mock('../durable.js', () => ({
  syncDir: (dir: string) => synced.push({ dir, saved: fs.existsSync(saved) }),
}))

describe('createDiskFileStore(root, crypto).put(ref, bytes)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pond-store-'))
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

  /**
   * Inputs:   the first file a pad stores in a Space, so its folders don't exist yet
   * Expected: after the file is in place, every folder that gained an entry is flushed: the
   *           Space's, the pad's, the store's and the one holding the store
   */
  it('flushes the folders so a new file survives a power cut', async () => {
    const root = path.join(tmp, 'files')
    saved = path.join(root, 'notes', 'S1', 'f1')

    await createDiskFileStore(root, createCrypto(Buffer.alloc(32, 1))).put(
      { padId: 'notes', spaceId: 'S1', fileId: 'f1' },
      Buffer.from('hello'),
    )

    expect(synced).toEqual(
      [path.join(root, 'notes', 'S1'), path.join(root, 'notes'), root, tmp].map((dir) => ({
        dir,
        saved: true,
      })),
    )
  })
})
