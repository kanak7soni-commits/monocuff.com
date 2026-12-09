import 'server-only'

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { FileStorage } from './index'
import { UPLOADS_PATH, isStorageKey } from './keys'

/**
 * Uploads on this server's disk: under public/uploads by default (UPLOAD_DIR to put them
 * elsewhere, as the tests do), served at /uploads/<key>. Each file is written to a temporary
 * name and renamed into place, so a half-written file is never served.
 */
export class LocalDiskStorage implements FileStorage {
  readonly root: string

  constructor(root = process.env.UPLOAD_DIR || join(process.cwd(), 'public', 'uploads')) {
    // Known only at run time, so the build must not try to trace it: without the comment Turbopack
    // warns and copies the whole project, public/ included, into every server route that reaches
    // this file. Uploads are read from this folder at run time, never bundled.
    this.root = resolve(/*turbopackIgnore: true*/ root)
  }

  /** The file's path on disk, refusing anything that is not a plain key inside the root. */
  private pathOf(key: string): string {
    if (!isStorageKey(key)) throw new RangeError(`Not a storage key: ${key}`)
    const path = resolve(this.root, ...key.split('/'))
    if (!path.startsWith(this.root + sep)) throw new RangeError(`Not a storage key: ${key}`)
    return path
  }

  async put(key: string, bytes: Uint8Array): Promise<{ url: string }> {
    const path = this.pathOf(key)
    await mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.${randomUUID()}.part`
    await writeFile(temporary, bytes, { flag: 'wx' })
    await rename(temporary, path)
    return { url: `${UPLOADS_PATH}/${key}` }
  }

  async read(key: string): Promise<Uint8Array | null> {
    if (!isStorageKey(key)) return null
    try {
      return await readFile(this.pathOf(key))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  async remove(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true })
  }
}
