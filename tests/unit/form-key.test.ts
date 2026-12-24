import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error'
import { redirect } from 'next/navigation'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_ANSWER, OLD_PAGE, type AdminResult } from '@/lib/admin-result'
import { FORM_KEY, isShown, newFormKey } from '@/lib/form-key'
import { useSendOnce } from '@/ui/admin/useSendOnce'

/** When the page on the screen was read. */
const page = vi.hoisted(() => ({ read: 0 }))
vi.mock('@/ui/admin/PageRead', async (load) => ({ ...(await load<object>()), pageRead: () => page.read }))

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('newFormKey', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is a UUID of its own each time', () => {
    const keys = Array.from({ length: 50 }, newFormKey)
    for (const key of keys) expect(key).toMatch(UUID)
    expect(new Set(keys).size).toBe(50)
  })

  it('is made on a page without https too, where the browser has no randomUUID', () => {
    const { crypto } = globalThis
    vi.stubGlobal('crypto', { getRandomValues: <T extends ArrayBufferView>(into: T) => crypto.getRandomValues(into) })
    const keys = Array.from({ length: 50 }, newFormKey)
    for (const key of keys) expect(key).toMatch(UUID)
    expect(new Set(keys).size).toBe(50)
  })
})

describe('isShown', () => {
  it('is true of the key and of what the page showed, by name', () => {
    for (const name of [FORM_KEY, 'version', 'seen', 'seenUntil', 'seenPlace', 'seenParcel', 'expected', 'expected.41', 'expectedTotal', 'toPack', 'toPack.41']) expect(isShown(name), name).toBe(true)
  })

  it('is false of what somebody fills in', () => {
    for (const name of ['', 'quantity', 'note', 'awb', 'arrives', 'versions', 'unseen', 'stock.41', 'price', 'products']) expect(isShown(name), name).toBe(false)
  })

  it('is true of no field of the office that somebody can fill in: a change to it would go unnoticed', () => {
    const files = ['src/app/(admin)', 'src/ui/admin'].flatMap((root) => readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.tsx')).map((name) => join(root, name)))
    const named = files.flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/<\w+\b[^<]*?\sname=(?:"|\{`)([\w.$]+)[^<]*/g)].filter(([, name]) => isShown(name!)).map(([tag]) => ({ file, tag })))
    expect(named.length).toBeGreaterThan(25)
    expect(named.filter(({ tag }) => !tag.startsWith('<input type="hidden"'))).toEqual([])
    // Nor does a dialog ask for one (`fields`), where it says what it shows in `hidden`.
    expect(files.filter((file) => [...readFileSync(file, 'utf8').matchAll(/\{ name: '([\w.]+)', label:/g)].some(([, name]) => isShown(name!)))).toEqual([])
  })
})

describe('the key a form is sent with (useSendOnce)', () => {
  type Answer = AdminResult | Error
  const DONE: Answer = { ok: true, message: 'Note added.' }
  const REFUSED: Answer = { ok: false, message: 'Enter a note.' }
  const LOST = new Error('Failed to fetch')

  /** A form of the office: what `send` answers, and the key each sending had. */
  function formOf(options?: Parameters<typeof useSendOnce>[1]) {
    const keys: string[] = []
    let next: Answer = LOST
    const held: { send?: ReturnType<typeof useSendOnce<AdminResult>> } = {}
    function Form() {
      held.send = useSendOnce<AdminResult>(async (_previous, form) => {
        keys.push(String(form.get(FORM_KEY)))
        if (next instanceof Error) throw next
        return next
      }, options)
      return null
    }
    renderToString(createElement(Form))
    const send = (answer: Answer, fields: Record<string, string>) => {
      next = answer
      const form = new FormData()
      for (const [name, value] of Object.entries(fields)) form.set(name, value)
      return held.send!(null, form)
    }
    return { keys, send }
  }
  /** Which sendings had the same key as the first, the second … : "aab" for a new key at the third. */
  const pattern = (keys: string[]) => keys.map((key) => 'abcdefgh'[[...new Set(keys)].indexOf(key)]).join('')

  beforeEach(() => {
    page.read = 1
  })

  it('stays until the form has been saved, however often it is sent or refused, and whatever is corrected on the same page', async () => {
    const { keys, send } = formOf()
    expect(await send(LOST, { note: 'Call after 6 pm' })).toEqual({ ok: false, message: NO_ANSWER })
    expect(await send(LOST, { note: 'Call after 6 pm' })).toEqual({ ok: false, message: NO_ANSWER })
    expect(await send(REFUSED, { note: '' })).toEqual(REFUSED)
    expect(await send(DONE, { note: 'Call after 7 pm' })).toEqual(DONE)
    expect(pattern(keys)).toBe('aaaa')
    expect(keys[0]).toMatch(UUID)
  })

  it('is another once it has been saved, for the same words too', async () => {
    const { keys, send } = formOf()
    for (let time = 0; time < 3; time += 1) await send(DONE, { quantity: '10' })
    expect(pattern(keys)).toBe('abc')
  })

  it('is another for something else filled in on a page read again since; the same contents keep it, whatever the page shows', async () => {
    const { keys, send } = formOf()
    await send(LOST, { quantity: '10', expected: '4', version: '1' })
    page.read = 2
    await send(LOST, { quantity: '10', expected: '14', version: '2' })
    await send(LOST, { quantity: '6', expected: '14', version: '2' })
    // Corrected again on the page as it is.
    await send(LOST, { quantity: '7', expected: '14', version: '2' })
    expect(pattern(keys)).toBe('aabb')
  })

  it('is another for another subject, and for one that is taken up again from a page read since, if its form says so', async () => {
    const show = formOf({ about: (form) => String(form.get('step')) })
    for (const step of ['hide', 'hide', 'show', 'hide']) await show.send(LOST, { step })
    expect(pattern(show.keys)).toBe('aabc')
    const button = formOf({ opened: () => page.read })
    await button.send(LOST, { orders: 'SF-0421' })
    await button.send(LOST, { orders: 'SF-0421' })
    page.read = 2
    await button.send(LOST, { orders: 'SF-0421' })
    expect(pattern(button.keys)).toBe('aab')
  })

  it('stays when the page had not said yet when it was read, as somebody pressed at once', async () => {
    page.read = 0
    const form = formOf()
    const button = formOf({ opened: () => page.read })
    for (const { send } of [form, button]) await send(LOST, { title: 'The mill at Karur' })
    page.read = 5
    for (const { send } of [form, button]) await send(LOST, { title: 'The mill at Karur, in the rain' })
    // Read again since, and from then on told apart.
    page.read = 6
    for (const { send } of [form, button]) await send(LOST, { title: 'The mill at Karur, in the sun' })
    expect(pattern(form.keys)).toBe('aab')
    expect(pattern(button.keys)).toBe('aab')
  })

  it('goes with a step that opens another page, which has been done', async () => {
    const { keys, send } = formOf()
    const opens = (() => {
      try {
        return redirect('/admin/complaints/CP-0007')
      } catch (error) {
        return error as Error
      }
    })()
    expect(await send(opens, { subject: 'Late delivery' })).toEqual({ ok: true })
    await send(LOST, { subject: 'Late delivery' })
    expect(pattern(keys)).toBe('ab')
  })

  it('is kept on a page opened before an update, which is told so instead of to check the connection', async () => {
    const { keys, send } = formOf()
    expect(await send(new UnrecognizedActionError('Server Action was not found'), { note: 'Call after 6 pm' })).toEqual(OLD_PAGE)
    await send(LOST, { note: 'Call after 6 pm' })
    expect(pattern(keys)).toBe('aa')
  })
})
