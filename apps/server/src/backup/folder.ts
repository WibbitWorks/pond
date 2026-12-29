/**
 * The backups sitting in the backup folder, for restoring one without uploading it. Only a name
 * this list holds can be opened: what a person sends is matched against it, never joined into a
 * path on its own.
 */
import { constants } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { Readable } from 'node:stream'
import type { FolderBackup } from '@pond/shared'
import { BackupError } from './errors.js'

/** A drive can collect years of copies; the newest are the ones anyone wants. */
const MOST_LISTED = 100
const STAMP = /-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})Z\.pond$/

/** Ordinary `.pond` files only: no links, folders or hidden files. Newest first. */
export async function listFolderBackups(dir: string | null): Promise<FolderBackup[]> {
  if (!dir) return []
  let items
  try {
    items = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const found: FolderBackup[] = []
  for (const item of items) {
    const { name } = item
    if (!item.isFile() || name.startsWith('.') || !name.endsWith('.pond')) continue
    let stat
    try {
      stat = await fs.lstat(path.join(dir, name))
    } catch {
      continue
    }
    // Pond's own names say when they were made. A copied file's time may not.
    const t = STAMP.exec(name)
    found.push({
      filename: name,
      madeAt: t ? `${t[1]}-${t[2]}-${t[3]}T${t[4]}:${t[5]}:${t[6]}.000Z` : stat.mtime.toISOString(),
      bytes: stat.size,
    })
  }
  return found.sort((a, b) => b.madeAt.localeCompare(a.madeAt)).slice(0, MOST_LISTED)
}

const gone = () =>
  new BackupError('backup_not_found', "That backup isn't in the backup folder any more.")

/** Opens one listed backup for reading. The caller must read the stream to the end or destroy it. */
export async function openFolderBackup(
  dir: string | null,
  filename: string,
): Promise<{ stream: Readable; bytes: number }> {
  const listed = (await listFolderBackups(dir)).find((b) => b.filename === filename)
  if (!listed) throw gone()
  let file
  try {
    // NOFOLLOW: a link swapped in since the list was read is refused, not followed.
    file = await fs.open(
      path.join(dir!, listed.filename),
      constants.O_RDONLY | constants.O_NOFOLLOW,
    )
  } catch {
    throw gone()
  }
  const stat = await file.stat()
  if (!stat.isFile()) {
    await file.close()
    throw gone()
  }
  return { stream: file.createReadStream(), bytes: stat.size }
}
