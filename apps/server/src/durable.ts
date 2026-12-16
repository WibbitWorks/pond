/**
 * Making writes survive a power cut. A rename or a new file's name can reach the disk before its
 * contents do, which leaves an empty file behind. Flush first, then rely on it.
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

/** Saves a folder's list of names (a new or renamed entry). */
export function syncDir(dir: string): void {
  const fd = fs.openSync(dir, 'r')
  try {
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

/** Saves every file and folder under `root`, and `root` itself. */
export async function syncTree(root: string): Promise<void> {
  for (const entry of await fsp.readdir(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name)
    if (entry.isDirectory()) await syncTree(full)
    else if (entry.isFile()) await syncPath(full)
  }
  await syncPath(root)
}

async function syncPath(target: string): Promise<void> {
  const handle = await fsp.open(target, 'r')
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}
