import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * A new version of the shop goes online while a page is open: the framework loads the page again, and the note the page
 * leaves tells the next one where it had set out for and what it was showing (src/ui/after-update.ts). A browser's tab is
 * imitated here, one page after another; the shop itself does it in tests/e2e/new-version.spec.ts.
 */

const SHOP = 'https://shop.example'
const at = (path: string) => new URL(path, SHOP).href

let kept: Map<string, string>
let now: number

beforeEach(() => {
  kept = new Map()
  now = 1_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

interface Arrival {
  /** The page it was asked for from. */
  from?: string
  type?: 'navigate' | 'reload' | 'back_forward'
}

/** Opens a page in the tab, with the shop's scripts loaded anew. */
async function open(path: string, { from, type = 'navigate' }: Arrival = {}) {
  const location = { href: at(path), assign: vi.fn(), replace: vi.fn() }
  const hidden: (() => void)[] = []
  vi.stubGlobal('window', { location, addEventListener: (name: string, then: () => void) => name === 'pagehide' && hidden.push(then) })
  vi.stubGlobal('document', { referrer: from ? at(from) : '' })
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type } as unknown as PerformanceEntry])
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  })
  vi.resetModules()
  const page = await import('@/ui/after-update')
  page.goOnAfterUpdate()
  return {
    ...page,
    location,
    /** The router has drawn the next page: another address, the same scripts. */
    arrive: (next: string) => void (location.href = at(next)),
    /** The browser takes the page away. */
    go: () => hidden.forEach((then) => then()),
    /** Where the page sends the customer on to. */
    onTo: () => location.replace.mock.calls.map(([to]) => to as string),
  }
}

/** The page is loaded again by the framework, at the address it has. */
const again = (path: string) => open(path, { from: path })

describe('a page that makes way for a new version of the shop', () => {
  it('goes on to the order it had just placed, and says there what it was saying', async () => {
    const checkout = await open('/checkout', { from: '/bag' })
    checkout.carry('said', () => [{ message: 'Your order has been placed' }])
    checkout.settingOut('/order/SF-0420')
    checkout.go()
    const same = await again('/checkout')
    expect(same.onTo()).toEqual([at('/order/SF-0420')])
    // It shows nothing itself on the way.
    expect(same.broughtAlong('said')).toBeNull()
    same.go()
    const order = await open('/order/SF-0420', { from: '/checkout' })
    expect(order.onTo()).toEqual([])
    expect(order.broughtAlong('said')).toEqual([{ message: 'Your order has been placed' }])
    expect(order.broughtAlong('said')).toBeNull()
    expect(kept.size).toBe(0)
  })

  it('sends nobody round in a circle', async () => {
    const checkout = await open('/checkout')
    checkout.settingOut('/order/SF-0420')
    checkout.go()
    expect((await again('/checkout')).onTo()).toHaveLength(1)
    // That page has sent them back.
    expect((await again('/checkout')).onTo()).toEqual([])
    expect((await again('/checkout')).onTo()).toEqual([])
  })

  it('shows again what it was showing, whatever part of it the address had named', async () => {
    const product = await open('/products/the-oxford-shirt?colour=sky#reviews')
    const leaving: boolean[] = []
    product.carry('bag', (left) => (leaving.push(left), { added: true }))
    product.carry('said', () => null)
    product.go()
    const same = await open('/products/the-oxford-shirt?colour=sky', { from: '/products/the-oxford-shirt?colour=sky' })
    expect([same.onTo(), same.broughtAlong('bag'), same.broughtAlong('said')]).toEqual([[], { added: true }, null])
    expect(leaving).toEqual([false])
  })

  it('has arrived where the framework loads the page it had set out for', async () => {
    const product = await open('/products/the-oxford-shirt')
    product.carry('said', () => ['Added to your wishlist'])
    product.carry('bag', (leaving) => (leaving ? null : { added: false }))
    product.settingOut('/wishlist')
    product.go()
    const wishlist = await open('/wishlist', { from: '/products/the-oxford-shirt' })
    expect([wishlist.onTo(), wishlist.broughtAlong('said'), wishlist.broughtAlong('bag')]).toEqual([[], ['Added to your wishlist'], null])
  })

  it('goes on to the payment provider, and only from there: whoever comes back stays', async () => {
    const checkout = await open('/checkout')
    checkout.leaveFor('https://pay.example/session/7')
    expect(checkout.location.assign).toHaveBeenCalledWith('https://pay.example/session/7')
    checkout.go()
    const left = new Map(kept)
    expect((await again('/checkout')).onTo()).toEqual(['https://pay.example/session/7'])
    // The browser had gone there at once, and the customer cancels the payment.
    kept = left
    expect((await open('/checkout', { from: 'https://pay.example/session/7' })).onTo()).toEqual([])
    expect(kept.size).toBe(0)
  })
})

describe('a page that is left in any other way', () => {
  const leave = async (then?: (page: Awaited<ReturnType<typeof open>>) => void) => {
    const page = await open('/checkout')
    page.carry('said', () => ['Your bag has been updated'])
    page.settingOut('/order/SF-0420')
    then?.(page)
    page.go()
  }
  const nothing = (page: Awaited<ReturnType<typeof open>>) => expect([page.onTo(), page.broughtAlong('said'), kept.size]).toEqual([[], null, 0])

  it('is the page asked for when the customer loads it again, comes back to it or opens it anew', async () => {
    await leave()
    nothing(await open('/checkout', { from: '/checkout', type: 'reload' }))
    await leave()
    nothing(await open('/checkout', { from: '/checkout', type: 'back_forward' }))
    await leave()
    nothing(await open('/checkout'))
    await leave()
    nothing(await open('/checkout', { from: '/bag' }))
    await leave()
    nothing(await open('/', { from: '/checkout' }))
  })

  it('leaves nothing a minute later, nor where it had long arrived or set out long before', async () => {
    await leave()
    now += 61_000
    nothing(await again('/checkout'))
    await leave((page) => page.arrive('/order/SF-0420'))
    expect((await again('/order/SF-0420')).onTo()).toEqual([])
    await leave(() => (now += 61_000))
    expect((await again('/checkout')).onTo()).toEqual([])
  })

  it('leaves no entry in the browser when there is nothing to tell', async () => {
    const page = await open('/')
    page.carry('said', () => null)
    const end = page.carry('bag', () => ({ added: false }))
    end()
    page.go()
    expect(kept.size).toBe(0)
  })

  it('works without storage, as in a private window', async () => {
    const page = await open('/checkout')
    const off = () => {
      throw new Error('storage is off')
    }
    vi.stubGlobal('sessionStorage', { getItem: off, setItem: off, removeItem: off })
    page.settingOut('/order/SF-0420')
    expect(() => page.go()).not.toThrow()
    expect(() => page.goOnAfterUpdate()).not.toThrow()
  })
})
