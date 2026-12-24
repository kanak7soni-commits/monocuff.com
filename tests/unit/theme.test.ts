/**
 * The reskin promise (README "Reskin for another store"): another store changes src/theme/tokens.css
 * (colours, type, spacing, motion), src/theme/store.ts (name, legal details, contacts, policies,
 * order numbers…), src/theme/fonts.ts (the house typeface) and its own content (src/content), and
 * nothing else. So no colour, store name, order-number prefix, contact, legal detail or typeface
 * may be written into the code.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EXAMPLE_ORDER_NUMBER, isOrderNumber, looksLikeOrderNumber, orderNumberFor, returnNumberFor } from '@/lib/ids'
import { CONTRAST_PAIRS, contrastFailures, contrastMessage, roleColours } from '@/lib/site/contrast'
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

  it('never set text in the edge colour, which another store may make too light to read', () => {
    // DESIGN.md §15: celadon and amber edges are too light for text, so text in the thread's colour uses --thread-text.
    const found = code
      .filter(({ path }) => path.endsWith('.css'))
      .flatMap(({ path, text }) => [...withoutComments(text).matchAll(/(?:^|[\s;{])(?:color|fill):\s*var\(--thread\)/g)].map(() => path))
    expect(found).toEqual([])
  })

  it('set what is wrong in the colour of errors, never in the thread’s, which says “In stock”', () => {
    const found = code
      .filter(({ path }) => path.endsWith('.css'))
      .flatMap(({ path, text }) =>
        [...withoutComments(text).matchAll(/([^{}]*)\{([^{}]*)\}/g)]
          .filter(([, selector, rules]) => /\.(?:error|problem|flag|live|\w+(?:Error|Problem|Warning))\b/.test(selector!) && /(?:^|[\s;])(?:border-left|color):[^;]*var\(--thread/.test(rules!))
          .map(([, selector]) => `${path} ${selector!.trim()}`),
      )
    expect(found).toEqual([])
  })

  it('keep every text role readable on the page ground and on surfaces (WCAG 2.2 AA, 4.5 : 1)', () => {
    // The same check the office runs on a palette chosen in Settings, Appearance (src/lib/site/contrast.ts).
    expect(contrastFailures(roleColours(tokens)).map(contrastMessage)).toEqual([])
    const pairs = CONTRAST_PAIRS.map((p) => `${p.text} on ${p.ground}`)
    for (const text of ['--ink', '--ink-muted', '--thread-text', '--negative', '--sale', '--positive', '--chalk']) {
      for (const ground of ['--ground', '--surface']) expect(pairs).toContain(`${text} on ${ground}`)
    }
    // The shaded panels, the dark ground, and what must be seen rather than read: borders and filled buttons.
    for (const pair of ['--ink on --surface-sunk', '--ink-muted on --surface-sunk', '--sale on --tag', '--ink on --pattern-paper', '--surface on --ink', '--inverse-body on --inverse', '--inverse-thread on --inverse', '--line on --surface', '--inverse-line on --inverse', '--button on --ground', '--button on --surface']) {
      expect(pairs).toContain(pair)
    }
  })

  it('put only the panels’ light colour on the ink: another palette can turn the colours for dark grounds dark', () => {
    const found = code
      .filter(({ path }) => path.endsWith('.css') && !path.includes('(internal)'))
      .flatMap(({ path, text }) =>
        [...withoutComments(text).matchAll(/([^{}]*)\{([^{}]*)\}/g)]
          .filter(([, , rules]) => /background(?:-color)?:\s*var\(--ink\)/.test(rules!) && /(?:^|[\s;])color:\s*var\(--(?!surface\))/.test(rules!))
          .map(([, selector]) => `${path} ${selector!.trim()}`),
      )
    expect(found).toEqual([])
  })
})

describe('parts that scroll', () => {
  it('hold what is placed in them, so words for screen readers never widen the page, nor push a drawer out of view as they are read', () => {
    const found = code
      .filter(({ path }) => path.endsWith('.css'))
      .flatMap(({ path, text }) => {
        const rules = [...withoutComments(text).matchAll(/([^{}]*)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector!.trim(), body: body! }))
        const holds = new Set(rules.filter(({ body }) => /(?:^|[\s;])position:/.test(body)).map(({ selector }) => selector))
        return rules.filter(({ selector, body }) => /overflow(?:-[xy])?:[^;]*(?:auto|scroll)/.test(body) && !holds.has(selector)).map(({ selector }) => `${path} ${selector}`)
      })
    expect(found).toEqual([])
  })
})

describe('a stand-in for a value not given', () => {
  it('is reckoned by itself: a sum has a calc() of its own, or what follows takes only its last part', () => {
    // var(--room, 100vw - 48px) / 20 is 100vw - 2.4px: a long store name was never made to fit.
    const found = code
      .filter(({ path }) => path.endsWith('.css'))
      .flatMap(({ path, text }) => [...withoutComments(text).matchAll(/var\(--[\w-]+,[^()]*\s[-+]\s[^()]*\)/g)].map(([part]) => `${path} ${part}`))
    expect(found).toEqual([])
  })
})

describe('type', () => {
  it('sets the house face’s weight beside every house size, as the scale says (STITCHFORD.md §2.4)', () => {
    // SemiBold for display to h2, Medium for h3 and names; a rule that sets one of these sizes sets its weight too.
    const weights: Record<string, string> = {
      display: 'var(--fw-heading)',
      h1: 'var(--fw-heading)',
      product: 'var(--fw-heading)',
      h2: 'var(--fw-heading)',
      h3: 'var(--fw-name)',
      card: 'var(--fw-name)',
    }
    const stylesheets = files(SRC)
      .filter((path) => path.endsWith('.css') && !path.endsWith('tokens.css'))
      .map((path) => ({ path: relative(ROOT, path), text: withoutComments(readFileSync(path, 'utf8')) }))
    const found = stylesheets.flatMap(({ path, text }) =>
      [...text.matchAll(/\{([^{}]*)\}/g)].flatMap(([, body]) => {
        const size = /font-size:\s*var\(--fs-(display|h1|product|h2|h3|card)\);/.exec(body!)
        if (!size) return []
        const weight = /font-weight:\s*([^;]+);/.exec(body!)?.[1]?.trim()
        return weight === weights[size[1]!] ? [] : [`${path}: --fs-${size[1]} with font-weight ${weight ?? 'unset'}`]
      }),
    )
    expect(found).toEqual([])
    expect(token('--fw-heading')).toBe('600')
    expect(token('--fw-name')).toBe('500')
  })
})

describe('the store’s name and order numbers', () => {
  it('are never written into the code, only read from store.ts', () => {
    const name = new RegExp(`\\b${store.name}\\b|${store.storageKeys.session.split('_')[0]}_|\\b${store.orderPrefix}-\\d|\\b${store.returnPrefix}-\\d`, 'i')
    const found = code.filter(({ text }) => name.test(withoutComments(text))).map(({ path }) => path)
    expect(found).toEqual([])
  })

  it('come with the store’s contacts, legal details and typefaces, which are not written into the code either', () => {
    const fonts = readFileSync(join(SRC, 'theme', 'fonts.ts'), 'utf8')
    const families = [...fonts.matchAll(/import \{([^}]+)\} from 'next\/font\/google'/g)].flatMap((m) => m[1]!.split(',').map((f) => f.trim().replace(/_/g, ' ')))
    expect(families.length).toBeGreaterThan(0)
    const digits = (phone: string) => phone.replace(/\D/g, '')
    const facts = [
      store.legalName,
      store.registeredOffice,
      store.gstin,
      store.upiPayee,
      store.clientServices.email,
      store.grievanceOfficer.email,
      store.grievanceOfficer.name,
      store.clientServices.email.split('@')[1]!,
      ...families,
    ]
    const phones = [store.clientServices.phone, store.grievanceOfficer.phone].map(digits)
    const found = code.flatMap(({ path, text }) => {
      // Checkout explains the GSTIN field with the usual made-up example, which the stand-in store's GSTIN also is.
      const plain = withoutComments(text).replaceAll(`GSTIN, for example ${store.gstin}`, '')
      const spaced = plain.replace(/[\s()+-]/g, '')
      return [
        ...facts.filter((fact) => plain.toLowerCase().includes(fact.toLowerCase())).map((fact) => `${path}: ${fact}`),
        ...phones.filter((phone) => spaced.includes(phone)).map((phone) => `${path}: ${phone}`),
      ]
    })
    expect(found).toEqual([])
  })

  it('follow the prefixes in store.ts', () => {
    expect(orderNumberFor(419)).toBe(`${store.orderPrefix}-0419`)
    expect(returnNumberFor(120)).toBe(`${store.returnPrefix}-0120`)
    expect(isOrderNumber(EXAMPLE_ORDER_NUMBER)).toBe(true)
    expect(isOrderNumber(`${store.orderPrefix}-12`)).toBe(false)
    expect(isOrderNumber('XX-0419')).toBe(false)
    // The track form's check in the browser takes the number as customers type it, with this prefix.
    for (const typed of [EXAMPLE_ORDER_NUMBER, ` ${store.orderPrefix.toLowerCase()} 0396 `, `${store.orderPrefix}0396`, '396']) {
      expect(looksLikeOrderNumber(typed), typed).toBe(true)
    }
    for (const typed of ['XX-0396', `${store.orderPrefix}-`, `${store.orderPrefix}-1234567`, '']) {
      expect(looksLikeOrderNumber(typed), typed).toBe(false)
    }
  })
})
