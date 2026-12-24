import { readdirSync, readFileSync } from 'node:fs'
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { NO_ANSWER } from '@/lib/admin-result'
import { noAnswer } from '@/ui/admin/no-answer'
import { oldPage } from '@/ui/old-page'

/*
 * A page can stay open over a deployment that takes the action behind one of its buttons away. Pressed again, that
 * button fails for ever, and "Please try again" or "Please check your connection" would send its reader round in
 * circles: only a new page helps, and that is what is said (`oldPage` in the shop, `noAnswer` in the office).
 */

const unknown = new UnrecognizedActionError('Server Action "7f" was not found on the server.')
const lost = new TypeError('Failed to fetch')

describe('a press on a page opened before a deployment', () => {
  it('is told apart from a lost connection in the shop', () => {
    expect(oldPage(unknown)).toBe('Our website was updated after you opened this page. Please reload the page and try again.')
    expect(oldPage(lost)).toBeUndefined()
    expect(oldPage('nothing')).toBeUndefined()
  })

  it('is told apart from a lost connection in the office, where the form then offers the latest version', () => {
    expect(noAnswer(unknown)).toEqual({ ok: false, conflict: true, message: 'The office was updated after you opened this page. Please reload the page and try again.' })
    expect(noAnswer(unknown, 'The items could not be loaded. Please try again.')).toEqual(noAnswer(unknown))
    expect(noAnswer(lost)).toEqual({ ok: false, message: NO_ANSWER })
    expect(noAnswer(lost, 'The items could not be loaded. Please try again.')).toEqual({ ok: false, message: 'The items could not be loaded. Please try again.' })
  })
})

/** Failures nobody is told of, or that are no action's: how many the file has, and why. */
const NOT_TOLD: Record<string, readonly [number, string]> = {
  'src/ui/SideSwitch/index.tsx': [1, 'kept for the next visit; the choice made here stands without it'],
  'src/ui/PinCheck/index.tsx': [1, 'the PIN code of an earlier visit: the field is there to type it again'],
  'src/ui/BagDrawer/parts.tsx': [1, 'the bag is shown without the day it would arrive'],
  'src/ui/SignInDrawer/index.tsx': [1, 'the welcome is shown without the latest order'],
  'src/ui/admin/CustomerMessage/index.tsx': [1, 'the clipboard'],
  'src/ui/admin/VersionHistory/RestoreChanges.tsx': [1, 'it says that the version can be restored all the same, and the dialog tells the rest'],
  'src/ui/admin/ProductPicker/index.tsx': [1, 'a product known by its address stays shown by it'],
  'src/app/(shop)/wishlist/WishlistView.tsx': [1, 'a size kept for the next visit'],
  'src/app/(shop)/account/addresses/AddressBook.tsx': [1, 'the city and the state are then filled in by hand'],
  'src/app/(checkout)/checkout/pay/[paymentId]/PaymentView.tsx': [2, 'the payment is asked for again every few seconds; the test gateway’s own buttons'],
  'src/app/(gateway)/pay/test/[paymentId]/TestGateway.tsx': [1, 'the built-in test gateway, which no customer sees'],
  'src/app/(admin)/admin/(bare)/sign-in/StaffSignInForm.tsx': [1, 'whether this browser is signed in already: the form is there'],
  'src/app/(admin)/admin/(bare)/password/RecoveryCodes.tsx': [1, 'the clipboard'],
  'src/app/(admin)/admin/(office)/orders/new/NewOrderForm.tsx': [1, 'what is known of a customer is offered; the fields are filled in by hand without it'],
}

/** The failures a component handles itself (`catch`, `.catch(…)`, `.then(…, …)`), as they are written. */
function failures(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const look = (at: ts.Node) => {
    if (ts.isCatchClause(at)) found.push(at.getText(source))
    if (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression)) {
      const { text } = at.expression.name
      const handler = text === 'catch' ? at.arguments[0] : text === 'then' ? at.arguments[1] : undefined
      if (handler) found.push(handler.getText(source))
    }
    ts.forEachChild(at, look)
  }
  look(source)
  return found
}

describe('every component that calls an action itself', () => {
  const files = ['src/app', 'src/ui'].flatMap((folder) => readdirSync(folder, { recursive: true, encoding: 'utf8' }).map((name) => `${folder}/${name}`)).filter((file) => {
    if (!/\.tsx?$/.test(file)) return false
    const text = readFileSync(file, 'utf8')
    return /^'use client'/.test(text) && text.includes("from '@/app/actions/")
  })

  it.each(files.map((file) => ({ file, all: failures(file) })).filter(({ all }) => all.length))('$file', ({ file, all }) => {
    const silent = all.filter((failure) => !/\b(oldPage|noAnswer)\(/.test(failure))
    expect(silent, NOT_TOLD[file]?.[1]).toHaveLength(NOT_TOLD[file]?.[0] ?? 0)
  })

  it('has no exception that is not needed any more', () => {
    expect(Object.keys(NOT_TOLD).filter((file) => !files.includes(file))).toEqual([])
  })
})
