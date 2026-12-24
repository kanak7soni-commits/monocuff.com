import { describe, expect, it } from 'vitest'
import { customersAddress, givenName } from '@/lib/given-name'

/* The name somebody is greeted by, in messages, on the order's page and in the account (src/lib/given-name.ts). */

describe('the name somebody is greeted by', () => {
  it('is the first of a name', () => {
    expect(givenName('Ananya Rao')).toBe('Ananya')
    expect(givenName('  Meera   Lakshmi Iyer ')).toBe('Meera')
    expect(givenName('Om Prakash')).toBe('Om')
    expect(givenName('मीरा अय्यर')).toBe('मीरा')
    expect(givenName('Kabir')).toBe('Kabir')
    expect(givenName('Rao, Ananya')).toBe('Rao')
  })

  it('is never an initial, a title or a shortened name before it', () => {
    expect(givenName('R. Venkatesh')).toBe('Venkatesh')
    expect(givenName('S Karthik')).toBe('Karthik')
    expect(givenName('K.S.Ravikumar')).toBe('Ravikumar')
    expect(givenName('Dr Anita Desai')).toBe('Anita')
    expect(givenName('Smt. Kamala Devi')).toBe('Kamala')
    expect(givenName('डॉ. अनीता देसाई')).toBe('अनीता')
    expect(givenName('Md Imran Khan')).toBe('Imran')
    expect(givenName('Mohd. Salman')).toBe('Salman')
  })

  it('keeps the title of a family name alone', () => {
    expect(givenName('Dr Rao')).toBe('Dr Rao')
    expect(givenName('Mrs. L. Fernandes')).toBe('Mrs. Fernandes')
  })

  it('is what there is when a name is initials or a title alone, without the full stop that ends a sentence', () => {
    expect(givenName('R. K.')).toBe('R. K')
    expect(givenName('J')).toBe('J')
    expect(givenName('Shri')).toBe('Shri')
    expect(givenName('Md')).toBe('Md')
  })

  it('is nothing without a name', () => {
    for (const none of ['', '  ', null, undefined]) expect(givenName(none)).toBeNull()
  })
})

describe('the address on an order that is its customer’s own', () => {
  const at = (fullName: string, city: string) => ({ fullName, city })
  const friend = at('Nikhil Menon', 'Kochi')
  const own = (billingAddress: ReturnType<typeof at> | null, gstin: string | null = null) => customersAddress({ shippingAddress: friend, billingAddress, gstin }).fullName

  it('is the one for billing when the order goes to somebody else', () => {
    expect(own(at('Farida Khan', 'Hyderabad'))).toBe('Farida Khan')
  })

  it('is the one for delivery when there is no other, when both are theirs, and when a company is billed', () => {
    expect(own(null)).toBe('Nikhil Menon')
    expect(own(at('nikhil K. Menon', 'Thrissur'))).toBe('Nikhil Menon')
    expect(own(at('Menon Textiles', 'Kochi'), '32ABCDE1234F1Z5')).toBe('Nikhil Menon')
  })
})
