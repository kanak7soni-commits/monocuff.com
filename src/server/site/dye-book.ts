import 'server-only'

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dyeBookFrom, type DyeBook } from '@/lib/site/appearance'

/*
 * The dye book of src/theme/tokens.css, read from the stylesheet itself: its named colours, the
 * roles that use each and the wordmark's spacing. Settings, Appearance checks a palette's contrast
 * against these roles; the root layout sets on <html> only what differs from them. tokens.css stays
 * the one place colours are written. Read from the project's folder (as Next.js reads local files
 * for its image routes; the file is traced into the deployment).
 *
 * Null if the stylesheet cannot be read: the shop then shows tokens.css as it was built (the
 * stored appearance is not applied) and the office refuses to save a palette it cannot check.
 */

let book: DyeBook | null | undefined

export function getDyeBook(): DyeBook | null {
  if (book !== undefined) return book
  try {
    book = dyeBookFrom(readFileSync(join(process.cwd(), 'src', 'theme', 'tokens.css'), 'utf8'))
  } catch (error) {
    console.error('[appearance] tokens.css could not be read, so the stored appearance is not applied:', error)
    book = null
  }
  return book
}
