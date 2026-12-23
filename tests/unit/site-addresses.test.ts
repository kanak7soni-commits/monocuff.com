import { describe, expect, it } from 'vitest'
import { addressesLeading, oldAddressFrom, withAddressesMoved } from '@/lib/site/addresses'

/* Addresses that change (Change address) and the old ones that send visitors on (Site, Old addresses). */

const SITE = 'https://www.stitchford.com'

describe('an old address as typed', () => {
  it('is kept in lower case, without the shop’s own domain, a search or a trailing slash', () => {
    for (const typed of ['/diwali', 'diwali', ' /Diwali/ ', 'https://stitchford.com/diwali?x=1', 'https://www.stitchford.com/diwali#a']) {
      expect(oldAddressFrom(typed, SITE), typed).toEqual({ ok: true, path: '/diwali' })
    }
  })

  it('is read from the shop’s address as it is printed, without https, and a file’s name in an address stays one', () => {
    for (const typed of ['stitchford.com/diwali', 'www.stitchford.com/diwali/', 'Stitchford.com/Diwali?x=1']) expect(oldAddressFrom(typed, SITE), typed).toEqual({ ok: true, path: '/diwali' })
    expect(oldAddressFrom('localhost:3452/diwali', 'http://localhost:3452')).toEqual({ ok: true, path: '/diwali' })
    expect(oldAddressFrom('index.php/shirts', SITE)).toEqual({ ok: true, path: '/index.php/shirts' })
    expect(oldAddressFrom('stitchford.com', SITE)).toMatchObject({ ok: false, message: expect.stringContaining('home page') })
    for (const typed of ['example.com/diwali', 'www.example.fr/diwali', 'shop.example.co.in/a']) expect(oldAddressFrom(typed, SITE), typed).toMatchObject({ ok: false, message: expect.stringContaining('another website') })
  })

  it('is refused for another website, the home page, the shop’s own addresses and what no address holds', () => {
    for (const typed of ['', '/', 'https://example.com/diwali', '/bag', '/checkout/pay', '/account/orders', '/admin', '/api/x', '/images/a.jpg', '/robots.txt', '/two words', '//example.com', '/a%2fb', '/../x']) {
      expect(oldAddressFrom(typed, SITE).ok, typed).toBe(false)
    }
  })
})

describe('where old addresses lead', () => {
  const answers = (...paths: string[]) => (path: string) => paths.includes(path)

  it('follows one old address through others to the page that answers', () => {
    const leading = addressesLeading([{ path: '/a', target: '/b' }, { path: '/b', target: '/c#part' }], answers('/c'))
    expect([...leading]).toEqual([['/a', '/c#part'], ['/b', '/c#part']])
  })

  it('leaves out an address that answers itself, one that leads nowhere and any that go round', () => {
    const rows = [{ path: '/own', target: '/c' }, { path: '/lost', target: '/gone' }, { path: '/x', target: '/y' }, { path: '/y', target: '/x' }, { path: '/self', target: '/self' }]
    expect(addressesLeading(rows, answers('/c', '/own')).size).toBe(0)
  })
})

describe('content following a moved address', () => {
  it('changes links and the links inside words, keeping what follows the address, and no address that only starts alike', () => {
    const page = {
      actions: [{ label: 'Read', href: '/help/care#wash' }],
      blocks: [{ type: 'p', text: 'See [care](/help/care), [washing](/help/care#wash) and [more](/help/care-kit).' }],
    }
    expect(withAddressesMoved(page, [{ from: '/help/care', to: '/help/shirt-care' }])).toEqual({
      actions: [{ label: 'Read', href: '/help/shirt-care#wash' }],
      blocks: [{ type: 'p', text: 'See [care](/help/shirt-care), [washing](/help/shirt-care#wash) and [more](/help/care-kit).' }],
    })
  })

  it('changes products, collections, stories and fabrics chosen by their address, only where one is chosen', () => {
    const product = [{ from: '/products/oxford', to: '/products/the-oxford' }]
    expect(withAddressesMoved({ productSlugs: ['oxford', 'other'], title: 'oxford' }, product)).toEqual({ productSlugs: ['the-oxford', 'other'], title: 'oxford' })
    const collection = [{ from: '/men/linen', to: '/men/linen-shirts' }]
    const collections = { introductions: { 'men/linen': { text: 'linen' }, 'men/oxford-shirts': { text: 'x' } }, lookRows: [{ slug: 'linen' }] }
    expect(withAddressesMoved(collections, collection)).toEqual({ introductions: { 'men/linen-shirts': { text: 'linen' }, 'men/oxford-shirts': { text: 'x' } }, lookRows: [{ slug: 'linen-shirts' }] })
    expect(withAddressesMoved({ readNext: 'a', journal: ['a', 'b'] }, [{ from: '/journal/a', to: '/journal/c' }])).toEqual({ readNext: 'c', journal: ['c', 'b'] })
    expect(withAddressesMoved({ fabric: 'linen' }, [{ from: '/fabrics/linen', to: '/fabrics/irish-linen' }])).toEqual({ fabric: 'irish-linen' })
  })

  it('answers with the very value when nothing in it changes', () => {
    const value = { a: ['/help/x', null, 3], b: { c: undefined } }
    expect(withAddressesMoved(value, [{ from: '/help/y', to: '/help/z' }])).toBe(value)
  })
})
