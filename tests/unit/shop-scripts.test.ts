import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { settingsWithFacts } from '@/lib/site/facts'
import { brandOf } from '@/lib/site/settings'
import { STARTING_BRAND, STARTING_ERROR } from '@/lib/site/starting-error'
import { startingSettings } from '@/lib/site/starting-settings'

/*
 * What a customer's phone downloads. The Client Components of the shop take what they need from small
 * modules (link-kind, social, product-photos, review-words, starting-error); the checks of the office's
 * forms (Zod and the schemas of the settings and documents, about 100 KB as sent) stay with the office
 * and the server. One import of a function that lives beside a schema brings them all back, so this
 * follows the imports of every Client Component outside the office.
 */

const SRC = join(process.cwd(), 'src')

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

const text = new Map(sources(SRC).map((path) => [path, readFileSync(path, 'utf8')]))
const startsWith = (path: string, directive: string) => new RegExp(`^\\s*(?:/\\*[\\s\\S]*?\\*/\\s*)?['"]${directive}['"]`).test(text.get(path) ?? '')

/** The file an import leads to, or the package's name. */
function target(from: string, name: string): string {
  if (!name.startsWith('@/') && !name.startsWith('.')) return name
  const base = name.startsWith('@/') ? join(SRC, name.slice(2)) : join(dirname(from), name)
  return ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map((end) => base + end).find((path) => text.has(path)) ?? name
}

/** What a file brings with it: its imports and re-exports, without those of types alone. */
function brings(path: string): string[] {
  const found: string[] = []
  for (const [, type, names = '', from] of (text.get(path) ?? '').matchAll(/^\s*(?:import|export)\s+(type\s+)?([^;'"]*?)\s*(?:from\s*)?['"]([^'"]+)['"]/gm)) {
    const only = names.trim().startsWith('{') && names.replace(/[{}\n]/g, ' ').split(',').every((name) => !name.trim() || name.trim().startsWith('type '))
    if (!type && !only) found.push(target(path, from!))
  }
  return found
}

/** The way from a Client Component to something it must not bring, as the files passed, or null. */
function wayTo(start: string, unwanted: (path: string) => boolean): string[] | null {
  const from = new Map<string, string | null>([[start, null]])
  const queue = [start]
  for (let path = queue.shift(); path; path = queue.shift()) {
    for (const next of brings(path)) {
      // A Server Action is called over the network: the browser gets its name, not its code.
      if (from.has(next) || startsWith(next, 'use server')) continue
      from.set(next, path)
      if (unwanted(next)) {
        const way = [next]
        for (let at: string | null | undefined = path; at; at = from.get(at)) way.unshift(at)
        return way.map((file) => (file.startsWith(SRC) ? relative(SRC, file) : file))
      }
      if (text.has(next)) queue.push(next)
    }
  }
  return null
}

const OFFICE = /\/\(admin\)\/|\/ui\/admin\/|\/\(internal\)\//
const shopComponents = [...text.keys()].filter((path) => startsWith(path, 'use client') && !OFFICE.test(path))

describe('the scripts a customer loads', () => {
  it('finds the Client Components of the shop', () => {
    expect(shopComponents.length).toBeGreaterThan(50)
    const names = shopComponents.map((path) => relative(SRC, path))
    for (const name of ['ui/BuyBox/index.tsx', 'ui/MobileMenu/index.tsx', 'app/global-error.tsx', 'app/(checkout)/checkout/CheckoutForm.tsx']) expect(names).toContain(name)
    // The office's own forms do check what is typed, which shows that the search finds an import of Zod.
    const editor = [...text.keys()].find((path) => path.endsWith('/site/menus/MenusEditor.tsx'))!
    expect(wayTo(editor, (path) => path === 'zod')).not.toBeNull()
  })

  it('hold none of the checks of the office’s forms', () => {
    const ways = shopComponents.map((path) => wayTo(path, (next) => next === 'zod')).filter((way) => way !== null)
    expect(ways.map((way) => way.join(' > '))).toEqual([])
  })

  it('hold nothing of the server', () => {
    const ways = shopComponents.map((path) => wayTo(path, (next) => next.startsWith(join(SRC, 'server')) || next === 'server-only')).filter((way) => way !== null)
    expect(ways.map((way) => way.join(' > '))).toEqual([])
  })
})

describe('the page shown when the whole site fails', () => {
  it('states the starting settings’ brand and words, which it holds on its own', () => {
    expect(STARTING_BRAND).toEqual(brandOf(startingSettings))
    expect(STARTING_ERROR).toEqual(settingsWithFacts(startingSettings).words.error)
  })
})
