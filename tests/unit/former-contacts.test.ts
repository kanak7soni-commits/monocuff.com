import { describe, expect, it } from 'vitest'
import { contactsChangedAfter, formerContactsAfter, type FormerContact } from '@/lib/former-contacts'

const at = new Date('2026-12-22T06:00:00Z')
const account = (extra: { mobile?: string | null; email?: string | null; emailVerifiedAt?: Date | null; formerContacts?: FormerContact[] } = {}) => ({
  mobile: '+919820041873',
  email: 'Ananya@example.in',
  emailVerifiedAt: at,
  formerContacts: [],
  ...extra,
})

describe('the numbers and addresses an account had before', () => {
  it('keeps what was changed, with the time, and whether it signed the customer in', () => {
    expect(formerContactsAfter(account(), { mobile: '+919820041874', email: 'ananya@example.in' }, at)).toEqual([{ contact: '+919820041873', until: at.toISOString(), signedIn: true }])
    expect(formerContactsAfter(account({ emailVerifiedAt: null }), { mobile: '+919820041873', email: null }, at)).toEqual([{ contact: 'ananya@example.in', until: at.toISOString(), signedIn: false }])
    expect(formerContactsAfter(account({ mobile: null, email: null, emailVerifiedAt: null }), { mobile: '+919820041873', email: 'a@example.in' }, at)).toEqual([])
  })

  it('names each once, with the latest time, and drops one the account has again', () => {
    const first = formerContactsAfter(account(), { mobile: '+919820041874', email: 'ananya@example.in' }, at)
    const back = formerContactsAfter(account({ mobile: '+919820041874', formerContacts: first }), { mobile: '+919820041873', email: 'ananya@example.in' }, at)
    expect(back.map((c) => c.contact)).toEqual(['+919820041874'])
    const later = new Date('2027-01-05T06:00:00Z')
    const again = formerContactsAfter(account({ formerContacts: [...back, { contact: '+919820041873', until: at.toISOString(), signedIn: true }] }), { mobile: '+919820041875', email: 'ananya@example.in' }, later)
    expect(again).toEqual([
      { contact: '+919820041874', until: at.toISOString(), signedIn: true },
      { contact: '+919820041873', until: later.toISOString(), signedIn: true },
    ])
  })

  it('tell whether the number or the address was changed after an order was begun', () => {
    const [before, after] = [new Date('2026-12-22T05:00:00Z'), new Date('2026-12-22T07:00:00Z')]
    const number = { contact: '+919820041873', until: at.toISOString(), signedIn: true }
    const email = { contact: 'ananya@example.in', until: at.toISOString(), signedIn: false }
    expect(contactsChangedAfter([number], before)).toEqual({ mobile: true, email: false })
    expect(contactsChangedAfter([email], before)).toEqual({ mobile: false, email: true })
    expect(contactsChangedAfter([number, email], after)).toEqual({ mobile: false, email: false })
    expect(contactsChangedAfter([], before)).toEqual({ mobile: false, email: false })
  })
})
