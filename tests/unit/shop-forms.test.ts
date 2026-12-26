import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ShopForm } from '@/ui/ShopForm'
import { KEEP_EARLY_PRESS } from '@/ui/ShopForm/early-press'

/*
 * What a customer types, or sends, before the page is ready (a slow phone): the forms of the shop keep it (src/ui/ShopForm).
 * The browser's side of it is in tests/e2e/early.spec.ts; the office's forms are held still instead (office-forms.test.ts).
 */

/** Every component of the shop, comments left out. */
const files = ['src/app', 'src/ui'].flatMap((root) =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.tsx') && !/^(\(admin\)|\(internal\)|admin)\//.test(name))
    .map((name) => ({ file: join(root, name), code: readFileSync(join(root, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') })),
)

/** Forms that need none of it, and why. */
const OTHERS: Record<string, string> = {
  'ShopForm/index.tsx': 'the form itself',
  'SearchDialog/index.tsx': 'opened by a page that is ready; the search page’s own form is the browser’s, and its field keeps what is typed',
  'MobileMenu/index.tsx': 'opened by a page that is ready',
  'ListingControls.tsx': 'the browser sends it; what is ticked is taken up by withEarlyTicks',
  'SideSwitch/index.tsx': 'the browser sends it',
  'NewsletterForm.tsx': 'its field keeps what is typed, and its button waits',
  'SignInForm/index.tsx': 'a form action, and takes up what was typed itself',
  'UnsubscribeForm.tsx': 'useFormAnswer: the browser sends it',
}

describe('a form of the shop filled in before the page is ready', () => {
  it('waits, in the HTML the server sends, for React to take it over', () => {
    const field = createElement('input', { value: 'Meera', readOnly: true })
    expect(renderToString(createElement(ShopForm, { id: 'track', className: 'form' }, field))).toMatch(/^<form class="form" id="track" data-waits="true">/)
    // Without an id of its own it is given one, by which its fields are found.
    expect(renderToStaticMarkup(createElement(ShopForm, null, field))).toMatch(/^<form id="[^"]+" data-waits="true">/)
  })

  it('keeps a press of Enter too, but at checkout, where only the button places the order', () => {
    expect(renderToStaticMarkup(createElement(ShopForm, { id: 'pay', onlyByButton: true }))).toBe('<form id="pay" data-waits="button"></form>')
    const withIt = files.filter(({ code }) => /<ShopForm\b[^>]*\bonlyByButton\b/.test(code)).map(({ file }) => file)
    expect(withIt).toEqual(['src/app/(checkout)/checkout/CheckoutForm.tsx'])
  })

  it('is a ShopForm wherever React answers for it', () => {
    expect(files.length).toBeGreaterThan(150)
    const plain = files.filter(({ code }) => /<form\b/.test(code)).map(({ file }) => file)
    const known = Object.keys(OTHERS)
    expect(plain.filter((file) => !known.some((other) => file.endsWith(`/${other}`))), 'use ShopForm (src/ui/ShopForm)').toEqual([])
    expect(known.filter((other) => !plain.some((file) => file.endsWith(`/${other}`)))).toEqual([])
    expect(files.filter(({ code }) => /<ShopForm\b/.test(code)).length).toBeGreaterThan(9)
  })

  it('has its early press kept by a script that every page carries before any other', () => {
    expect(readFileSync('src/app/layout.tsx', 'utf8')).toMatch(/<body>\s*<script dangerouslySetInnerHTML=\{\{ __html: KEEP_EARLY_PRESS \}\} \/>/)
    // One line that a browser of 2022 reads, with nothing in it that would end its element.
    expect(() => new Function(KEEP_EARLY_PRESS)).not.toThrow()
    expect(KEEP_EARLY_PRESS).not.toMatch(/[\n<]|=>|\?\./)
  })
})
