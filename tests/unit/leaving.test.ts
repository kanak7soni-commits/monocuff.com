import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { setOut, unlessLeft } from '@/ui/leaving'

/*
 * A link followed while something is being saved opens at once (src/ui/leaving.ts): React holds every link until an
 * asynchronous transition has ended, so what is sent ends its own as soon as the router sets out.
 */

/** A promise, with what settles it. */
function answer<T = string>() {
  let settle!: { with: (value: T) => void; not: (error: Error) => void }
  const promise = new Promise<T>((resolve, reject) => (settle = { with: resolve, not: reject }))
  return { promise, settle }
}

/** What has become of a promise by now. */
async function state(promise: Promise<unknown>) {
  let now = 'waiting'
  promise.then(
    () => (now = 'ended'),
    () => (now = 'failed'),
  )
  await new Promise((done) => setTimeout(done))
  return now
}

describe('something being saved', () => {
  it('ends with its answer while its page stays', async () => {
    const { promise, settle } = answer()
    const held = unlessLeft(promise)
    expect(await state(held)).toBe('waiting')
    settle.with('saved')
    expect(await state(held)).toBe('ended')
  })

  it('tells its page of an error', async () => {
    const { promise, settle } = answer()
    const held = unlessLeft(promise)
    settle.not(new Error('no connection'))
    await expect(held).rejects.toThrow('no connection')
  })

  it('holds nobody who goes on to another page, and is finished all the same', async () => {
    const { promise, settle } = answer()
    const done = vi.fn()
    const held = [unlessLeft(promise.then(done)), unlessLeft(new Promise(() => {}))]
    setOut()
    expect(await Promise.all(held.map(state))).toEqual(['ended', 'ended'])
    expect(done).not.toHaveBeenCalled()
    settle.with('saved')
    await state(promise)
    expect(done).toHaveBeenCalledExactlyOnceWith('saved')
  })

  it('is not ended by a page left before it was sent, and an error after the page was left is nobody’s', async () => {
    setOut()
    const { promise, settle } = answer()
    const held = unlessLeft(promise)
    expect(await state(held)).toBe('waiting')
    setOut()
    settle.not(new Error('no connection'))
    expect(await state(held)).toBe('ended')
  })
})

/** Every file of the shop and the office, comments left out. */
const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.tsx?$/.test(name))
  .map((name) => ({ file: join('src', name), code: readFileSync(join('src', name), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '') }))

describe('the rule that keeps links working', () => {
  /** On these pages nothing else is to be opened meanwhile (signing in or out, paying), or the next page opens with the answer. */
  const HELD_ON_PURPOSE = [
    'src/app/(checkout)/checkout/CheckoutForm.tsx',
    'src/app/(checkout)/checkout/pay/[paymentId]/PaymentView.tsx',
    'src/app/(gateway)/pay/test/[paymentId]/TestGateway.tsx',
    'src/app/(shop)/account/SignOutButton.tsx',
    'src/ui/SignInForm/index.tsx',
    'src/ui/useFormAnswer/index.ts',
  ]

  it('has every file send through useSending, but those where a link has to wait', () => {
    expect(files.length).toBeGreaterThan(700)
    const holding = files.filter(({ code }) => {
      const starts = ['startTransition', ...[...code.matchAll(/\[\s*\w*\s*,\s*(\w+)\s*\]\s*=\s*useTransition\(/g)].map(([, name]) => name!)]
      return starts.some((name) => new RegExp(`\\b${name}\\(\\s*async\\b`).test(code)) || /\buseActionState\s*[(<]/.test(code)
    })
    expect(holding.map(({ file }) => file).sort(), 'use useSending (src/ui/useSending)').toEqual(HELD_ON_PURPOSE)
  })

  it('has no form hand React an asynchronous function: that is a transition too', () => {
    const given = files.flatMap(({ file, code }) =>
      [...code.matchAll(/<(?:form|button|Button|OfficeForm)\b[^>]*?\b(?:action|formAction)=\{(\w+)\}/g)]
        .filter(([, name]) => new RegExp(`\\basync function ${name}\\b|\\b${name}\\s*=\\s*async\\b|\\bimport\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*'@/app/actions/`).test(code))
        .map(([, name]) => `${file}: ${name}`),
    )
    expect(given, 'call it from the function the form is given, and return nothing').toEqual([])
  })
})
