import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FIXED_PAGES, mayUnpublish } from '@/lib/site/content'

/* The written pages the shop's own code links to can be edited but never taken off (FIXED_PAGES, mayUnpublish). */

/** Source files of the shop's screens, without the office (its links lead to the office) and the internal pages. */
function filesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '(admin)' || entry.name === '(internal)' || entry.name === 'admin' ? [] : filesIn(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

describe('fixed pages', () => {
  it('are every written page the shop’s screens link to by address', () => {
    const linked = new Set<string>()
    for (const file of [...filesIn('src/app'), ...filesIn('src/ui')]) {
      for (const match of readFileSync(file, 'utf8').matchAll(/['"`](\/(?:help|legal|about|credits)(?:\/[a-z0-9-]+)?)(?:[#?][^'"`]*)?['"`]/g)) linked.add(match[1]!)
    }
    expect(linked.has('/legal/terms')).toBe(true)
    expect([...linked].filter((href) => !(FIXED_PAGES as readonly string[]).includes(href))).toEqual([])
    // About and Credits have pages of their own there, and nothing else names them: they alone can be unpublished.
    expect(FIXED_PAGES.filter(mayUnpublish)).toEqual(['/about', '/credits'])
    expect(mayUnpublish('/help/faqs')).toBe(true)
  })
})
