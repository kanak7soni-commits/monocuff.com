/**
 * The reskin promise (README "Reskin for another store"): another store changes src/theme/tokens.css
 * (colours, type, spacing, motion), src/theme/store.ts (name, legal details, contacts, policies,
 * order numbers…), src/theme/fonts.ts (the house typeface) and its own content (src/content), and
 * nothing else. So no colour, store name or order-number prefix may be written into the code.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EXAMPLE_ORDER_NUMBER, isOrderNumber, orderNumberFor, returnNumberFor } from '@/lib/ids'
import { invoiceNumber } from '@/lib/invoice'
import { store } from '@/theme/store'

const ROOT = join(__dirname, '..', '..')
const SRC = join(ROOT, 'src')
const tokens = readFileSync(join(SRC, 'theme', 'tokens.css'), 'utf8')

/** Per-store files: the theme, the written content and the stand-in catalogue. The styleguide is for development only. */
const PER_STORE = ['src/theme/', 'src/content/', 'src/server/data/', 'src/data/', 'src/app/(internal)/']

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

const code = files(SRC)
  .filter((path) => /\.(tsx?|css)$/.test(path))
  .map((path) => ({ path: relative(ROOT, path), text: readFileSync(path, 'utf8') }))
  .filter(({ path }) => !PER_STORE.some((prefix) => path.startsWith(prefix)))

/** The code without its comments, so explanations may still name the stand-in store. */
function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(),])\/\/.*$/gm, '$1')
}

/** The value of a custom property in tokens.css, following var() references. */
function token(name: string): string {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(tokens)
  if (!match) throw new Error(`no ${name} in tokens.css`)
  const value = match[1]!.trim()
  const ref = /^var\((--[\w-]+)\)$/.exec(value)
  return ref ? token(ref[1]!) : value
}

describe('colours', () => {
  it('are defined only in tokens.css', () => {
    const found = code
      .filter(({ path }) => path.endsWith('.css') || path.endsWith('.tsx'))
      .flatMap(({ path, text }) =>
        [...withoutComments(text).matchAll(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/gi)]
          // The pinked edge is cut with an alpha mask (black and transparent), not painted.
          .filter((m) => !/^#0{3,4}$/.test(m[0]))
          .map((m) => `${path}: ${m[0]}`),
      )
    expect(found).toEqual([])
  })

  it('give the browser’s toolbar the page ground', () => {
    expect(store.themeColor.toLowerCase()).toBe(token('--ground').toLowerCase())
  })
})

describe('the store’s name and order numbers', () => {
  it('are never written into the code, only read from store.ts', () => {
    const name = new RegExp(`\\b${store.name}\\b|${store.storageKeys.session.split('_')[0]}_|\\b${store.orderPrefix}-\\d|\\b${store.returnPrefix}-\\d`, 'i')
    const found = code.filter(({ text }) => name.test(withoutComments(text))).map(({ path }) => path)
    expect(found).toEqual([])
  })

  it('follow the prefixes in store.ts', () => {
    expect(orderNumberFor(419)).toBe(`${store.orderPrefix}-0419`)
    expect(returnNumberFor(120)).toBe(`${store.returnPrefix}-0120`)
    expect(isOrderNumber(EXAMPLE_ORDER_NUMBER)).toBe(true)
    expect(isOrderNumber(`${store.orderPrefix}-12`)).toBe(false)
    expect(isOrderNumber('XX-0419')).toBe(false)
    expect(invoiceNumber(orderNumberFor(419), new Date('2026-10-26T06:00:00Z'))).toBe(`${store.orderPrefix}/2026-27/0419`)
  })
})
