/** The featured fabric on the home page: its two links, whose words the owner writes. */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { startingSettings } from '@/lib/site/starting-settings'

const linen = {
  slug: 'linen', name: 'Linen', description: 'Light and cool.', origin: 'Kannur, Kerala', weight: '', usedFor: '', count: 5,
  swatchImage: '/images/editorial/linen-shirts-on-wooden-hangers.jpg', swatchWidth: 1200, swatchHeight: 1200, swatchPosition: null,
}
vi.mock('@/server/catalog', () => ({ getFabrics: async () => [linen, { ...linen, slug: 'denim', name: 'Denim' }], getCategories: vi.fn(), getProduct: vi.fn() }))
vi.mock('@/server/editorial', () => ({ getCardStock: vi.fn() }))
vi.mock('@/server/site/home', () => ({ photographCredit: async () => null }))
vi.mock('@/app/actions/bag', () => ({ addToBagAction: vi.fn(), getCartAction: vi.fn() }))
vi.mock('@/app/actions/wishlist', () => ({ setWishlistAction: vi.fn() }))

const { FabricSection } = await import('@/app/(shop)/[side]/HomeSections')

describe('the links of the featured fabric', () => {
  it('keep the space before their number, an amount or a Hindi word among the words', async () => {
    const words = { fabric: 'Featured fabric', fabricLink: 'Shop linen from ₹999', fabricsLink: '₹599 से सभी कपड़े देखें' }
    const section = renderToStaticMarkup(await FabricSection({ chosen: undefined, words: words as Parameters<typeof FabricSection>[0]['words'], storeName: 'Stitchford', scope: { ...startingSettings.sides, open: ['men'] } as never }))
    // The links are rows (inline-flex), in which words and number are one part: apart, they lose the space between them.
    const links = [...section.matchAll(/<a [^>]*href="(\/fabrics[^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, href, inside]) => [href, inside!.replace(/^<span>(.*)<\/span>$/s, '$1'), inside!])
    expect(links.map(([href, inside]) => [href, inside!.replace(/<[^>]+>/g, '')])).toEqual([
      ['/fabrics/linen', 'Shop linen from ₹999 (5)'],
      ['/fabrics', '₹599 से सभी कपड़े देखें (2)'],
    ])
    for (const [, inside, whole] of links) expect(inside, whole).not.toBe(whole)
  })
})
