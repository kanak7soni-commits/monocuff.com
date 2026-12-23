/**
 * The site shell's components rendered to HTML (header pieces, bag rows, the order summary), and
 * the pure helpers they use. Server Actions and the router are replaced with stubs.
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { totals } from '@/lib/pricing'
import { STARTING_RULES } from '@/lib/shop-rules'

let pathname = '/women'
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('@/app/actions/bag', () => ({
  getCartAction: vi.fn(),
  addToBagAction: vi.fn(),
  setQuantityAction: vi.fn(),
  removeLineAction: vi.fn(),
  moveToWishlistAction: vi.fn(),
}))
vi.mock('@/app/actions/subscriptions', () => ({ setSideAction: vi.fn(), subscribeAction: vi.fn() }))
vi.mock('@/app/actions/search', () => ({ searchAction: vi.fn() }))
vi.mock('@/app/actions/wishlist', () => ({ setWishlistAction: vi.fn() }))
vi.mock('@/app/actions/checkout', () => ({ checkPinAction: vi.fn() }))

const { sideFromPath, isSideHome } = await import('@/ui/SideSwitch/side')
const { SideSwitch } = await import('@/ui/SideSwitch')
const { MegaMenu, isCurrentPath } = await import('@/ui/MegaMenu')
const { MobileMenu } = await import('@/ui/MobileMenu')
const { SocialLinks } = await import('@/ui/SocialLinks')
const { OrderSummary, lineDetail, itemCountLabel } = await import('@/ui/OrderSummary')
const { BagLine, inSentence } = await import('@/ui/BagLine')
const { BagButton } = await import('@/ui/BagDrawer')
const { SearchButton } = await import('@/ui/SearchDialog')

const inkCoatLine = {
  id: 7,
  variantId: 3,
  productId: 1,
  productSlug: 'the-oxford-shirt',
  href: '/products/the-oxford-shirt',
  name: 'The Oxford Shirt',
  title: 'The Oxford Shirt in Ink',
  fabricLine: 'in Oxford cotton',
  colourName: 'Ink',
  size: 'S',
  sizeLabel: 'Size S (UK 8)',
  quantity: 2,
  maxQuantity: 5,
  stock: 6,
  unitPrice: 68_500_00,
  lineTotal: 1_37_000_00,
  discount: 0,
  image: { src: '/images/products/oxford-shirt/1-full-length.jpg', width: 1600, height: 2400, alt: 'The Oxford Shirt' },
}

describe('side helpers', () => {
  it('reads the side from the path and recognises the two home pages', () => {
    expect(sideFromPath('/women')).toBe('women')
    expect(sideFromPath('/men/oxford-shirts')).toBe('men')
    expect(sideFromPath('/menswear')).toBeNull()
    expect(sideFromPath('/products/the-oxford-shirt')).toBeNull()
    expect(sideFromPath(null)).toBeNull()
    expect(isSideHome('/men')).toBe(true)
    expect(isSideHome('/men/sale')).toBe(false)
  })

  it('marks a navigation item current on its page and below it', () => {
    expect(isCurrentPath('/women/oxford-shirts', '/women/oxford-shirts')).toBe(true)
    expect(isCurrentPath('/fabrics', '/fabrics/denim')).toBe(true)
    expect(isCurrentPath('/women/oxford', '/women/oxford-shirts')).toBe(false)
  })
})

describe('SideSwitch', () => {
  it('presses the side in the path, as buttons in a labelled group that also work as forms', () => {
    pathname = '/men/linen-shirts'
    const html = renderToStaticMarkup(h(SideSwitch))
    expect(html).toContain('role="group" aria-label="Shop for"')
    expect(html).toMatch(/action="\/men"[^>]*><button type="submit"[^>]*aria-pressed="true"[^>]*>Men</)
    expect(html).toMatch(/aria-pressed="false"[^>]*>Women</)
  })
})

describe('MegaMenu', () => {
  const props = {
    sides: {
      women: {
        categories: [{ label: 'Oxford shirts', href: '/women/oxford-shirts', count: 5 }],
        items: [
          { label: 'Oxford shirts', href: '/women/oxford-shirts', panel: { feature: null } },
          { label: 'Sale', href: '/women/sale', sale: true },
        ],
      },
      men: { categories: [], items: [] },
    },
    fabrics: [{ label: 'Denim', href: '/fabrics/denim' }],
  }

  it('names the navigation by side, marks the current section and keeps panels closed', () => {
    pathname = '/women/oxford-shirts'
    const html = renderToStaticMarkup(h(MegaMenu, props))
    expect(html).toContain('aria-label="Women’s shop"')
    expect(html).toMatch(/aria-current="page" href="\/women\/oxford-shirts"/)
    expect(html).toMatch(/aria-expanded="false" aria-controls="mega-women-1" aria-label="Oxford shirts menu"/)
    expect(html).toMatch(/id="mega-women-1"[^>]*hidden/)
    expect(html).toContain('5<span class="visually-hidden"> items</span>')
  })

  it('holds the categories and the fabrics in a panel, and no services column (STITCHFORD.md §8)', () => {
    pathname = '/women/oxford-shirts'
    const html = renderToStaticMarkup(h(MegaMenu, props))
    expect(html).toContain('Shop by category')
    expect(html).toContain('Shop by fabric')
    expect(html).not.toMatch(/Services|fitting|alteration|repair/i)
  })
})

describe('MegaMenu with the owner’s choices', () => {
  const photo = { src: '/images/a.jpg', width: 1200, height: 800, alt: 'A man in a linen shirt' }
  const html = () => {
    pathname = '/'
    return renderToStaticMarkup(
      h(MegaMenu, {
        sides: {
          women: { categories: [], items: [] },
          men: {
            categories: [{ label: 'Oxford shirts', href: '/men/oxford-shirts' }],
            items: [
              { label: 'Oxford shirts', href: '/men/oxford-shirts', panel: { photo: { image: photo, text: 'New linen for summer', link: { label: 'Shop linen', href: '/men/linen-shirts' } } } },
              { label: 'Oxford', href: '/men/oxford-shirts', panel: { feature: null } },
              { label: 'Contact', href: '/help/contact' },
            ],
          },
        },
        fabrics: [],
      }),
    )
  }

  it('shows a photograph with its text and link in a panel, and no count when the shop shows none', () => {
    expect(html()).toContain('alt="A man in a linen shirt"')
    expect(html()).toMatch(/New linen for summer[\s\S]*href="\/men\/linen-shirts"[^>]*>Shop linen/)
    expect(html()).not.toContain('> items</span>')
  })

  it('opens two links to one address each with its own panel, and none for a link without one', () => {
    expect(html().match(/aria-controls="mega-men-\d"/g)).toEqual(['aria-controls="mega-men-1"', 'aria-controls="mega-men-2"'])
  })
})

describe('MobileMenu', () => {
  const sections = {
    men: [
      { label: 'Oxford shirts', href: '/men/oxford-shirts', count: 5 },
      { label: 'Fabrics', href: '/fabrics' },
      { label: 'Sale', href: '/men/sale', sale: true },
    ],
    women: [{ label: 'Tailoring', href: '/women/tailoring', count: 2 }],
  }

  // With no side in the path the menu lists Men, the side the shop sells (STITCHFORD.md §3).
  it('lists the side in the path, else Men, with counts, and marks the current section as the desktop row does', () => {
    pathname = '/fabrics/oxford-cotton'
    const html = renderToStaticMarkup(h(MobileMenu, { sections, links: [], social: [], bag: null, account: null, brand: { name: 'Stitchford', wordmark: 'Stitchford', logo: null, logoDark: null }, regionLine: 'We deliver across India. Prices are in ₹ and include GST.' }))
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-label="Men’s shop"')
    expect(html).toMatch(/aria-current="page" href="\/fabrics"/)
    expect(html).not.toMatch(/aria-current="page" href="\/men\/oxford-shirts"/)
    expect(html).toContain('5 items')
    expect(html).not.toContain('Tailoring')
  })
})

describe('SocialLinks', () => {
  it('names each page beside its icon, in order, and shows nothing without any', () => {
    expect(renderToStaticMarkup(h(SocialLinks, { links: [] }))).toBe('')
    const html = renderToStaticMarkup(
      h(SocialLinks, {
        links: [
          { service: 'youtube', name: '', href: 'https://www.youtube.com/@stitchford' },
          { service: 'other', name: 'Threads', href: 'https://www.threads.net/@stitchford' },
        ],
      }),
    )
    expect(html).toContain('<ul aria-label="Social media"')
    expect([...html.matchAll(/<a href="([^"]+)"[^>]*><svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>([^<]+)<\/a>/g)].map((m) => [m[1], m[2]])).toEqual([
      ['https://www.youtube.com/@stitchford', 'YouTube'],
      ['https://www.threads.net/@stitchford', 'Threads'],
    ])
  })
})

describe('OrderSummary', () => {
  const sum = totals([
    { unitPrice: 68_500_00, quantity: 1, gstRule: { kind: 'apparel' } },
    { unitPrice: 19_800_00, quantity: 1, gstRule: { kind: 'apparel' } },
  ], STARTING_RULES)

  it('formats the detail line and the item count', () => {
    expect(lineDetail({ colourName: 'Ink', sizeLabel: 'Size S (UK 8)' })).toBe('Ink, size S (UK 8)')
    expect(lineDetail({ colourName: 'Chestnut', sizeLabel: 'One size' })).toBe('Chestnut, one size')
    expect(itemCountLabel(1)).toBe('1 item')
    expect(itemCountLabel(2)).toBe('2 items')
    expect(inSentence('The Oxford Shirt')).toBe('the Oxford Shirt')
  })

  it('shows the totals and GST in whole rupees, with no EMI or gift wrap line (STITCHFORD.md §5)', () => {
    const html = renderToStaticMarkup(
      h(OrderSummary, { lines: [{ ...inkCoatLine, quantity: 1, lineTotal: 68_500_00 }], totals: sum, deliveryLabel: 'Delivery, arrives Thursday 29 October' }),
    )
    expect(html).toContain('Order summary')
    expect(html).toContain('2 items')
    expect(html).toContain('Ink, size S (UK 8)')
    expect(html).toContain('Qty <span class="num">1</span>')
    expect(html).toContain('₹88,300')
    expect(html).toContain('Delivery, arrives Thursday 29 October')
    // Gift wrap is not offered (STITCHFORD.md §5): no row for it.
    expect(html).not.toMatch(/Gift wrap|handwritten card/i)
    expect(html).toMatch(/Includes GST of <span[^>]*><span[^>]*>₹13,469<\/span>/)
    expect(html).not.toMatch(/EMI|a month on select credit cards/)
    expect(html).not.toMatch(/\d\.\d\d</)
  })

  it('reads the free-delivery line out whole, and says when delivery has become free (STITCHFORD.md §5)', () => {
    const line = { ...inkCoatLine, quantity: 1, lineTotal: 699_00 }
    const one = totals([{ unitPrice: 699_00, quantity: 1, gstRule: { kind: 'apparel' } }], STARTING_RULES)
    const short = renderToStaticMarkup(h(OrderSummary, { lines: [line], totals: one, deliveryLabel: 'Delivery', freeDeliveryProgress: true }))
    expect(short).toMatch(/<p class="[^"]*" aria-live="polite" aria-atomic="true">Add (<span[^>]*>)+₹300(<\/span>)+ more for free delivery\.<\/p>/)
    // Brought by an offer that ends, with its end in the same line.
    const offered = renderToStaticMarkup(h(OrderSummary, { lines: [line], totals: { ...one, freeDeliveryShortfall: 100_00 }, freeDeliveryProgress: true, freeDeliveryEnds: 'Offer valid until Saturday 26 December.' }))
    expect(offered).toMatch(/₹100(<\/span>)+ more for free delivery\. Offer valid until Saturday 26 December\.<\/p>/)
    // Once free, a screen reader hears it (the row shows Free): the region was once simply emptied.
    const two = totals([{ unitPrice: 699_00, quantity: 2, gstRule: { kind: 'apparel' } }], STARTING_RULES)
    const free = renderToStaticMarkup(h(OrderSummary, { lines: [line], totals: two, deliveryLabel: 'Delivery', freeDeliveryProgress: true }))
    expect(free).toMatch(/aria-live="polite" aria-atomic="true"><span class="visually-hidden">Your order qualifies for free delivery\.<\/span><\/p>/)
    // Express costs its fee: nothing claims delivery is free.
    const express = totals([{ unitPrice: 699_00, quantity: 2, gstRule: { kind: 'apparel' } }], STARTING_RULES, { delivery: 'express' })
    expect(renderToStaticMarkup(h(OrderSummary, { lines: [line], totals: express, deliveryLabel: 'Express delivery', freeDeliveryProgress: true }))).not.toContain('Your order qualifies for free delivery.')
  })
})

describe('BagLine', () => {
  it('names each action after the item and shows the price for each when there are several', () => {
    const html = renderToStaticMarkup(h(BagLine, { line: inkCoatLine, onChange: () => {} }))
    // With its colour: two colours of an item can be in the bag.
    expect(html).toContain('aria-label="Move to wishlist: the Oxford Shirt in Ink"')
    expect(html).toContain('aria-label="Remove the Oxford Shirt in Ink"')
    expect(html).toContain('aria-label="Quantity of the Oxford Shirt in Ink"')
    expect(html).toContain('₹1,37,000')
    expect(html).toContain('each')
  })

  it('warns when the size has sold out since it was added', () => {
    const html = renderToStaticMarkup(h(BagLine, { line: { ...inkCoatLine, stock: 0 }, onChange: () => {} }))
    expect(html).toContain('Size S is sold out. Please remove this item to continue.')
  })
})

describe('header controls', () => {
  it('Bag (n) links to the full-page bag and says the count in words', () => {
    const two = renderToStaticMarkup(h(BagButton, { count: 2 }))
    expect(two).toContain('aria-label="Bag, 2 items"')
    expect(two).toContain('href="/bag"')
    expect(two).toContain('>Bag (2)</a>')
    expect(renderToStaticMarkup(h(BagButton, { count: null }))).toContain('>Bag</a>')
  })

  it('Search works without JavaScript as a form to /search', () => {
    const html = renderToStaticMarkup(h(SearchButton))
    expect(html).toMatch(/<form [^>]*action="\/search"/)
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('>Search</span>')
  })
})
