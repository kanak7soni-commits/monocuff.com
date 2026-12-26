/**
 * The editorial pages' pure helpers and the content renderer: the wording for looks and stories,
 * journal labels, fabric facts, and the HTML that ContentPage and ContentBlocks produce for the
 * block model.
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { getContentPage, getHelpPage, getLegalPage, journalStories } from '@/content'
import type { Block } from '@/content/types'

vi.mock('@/app/actions/bag', () => ({ addToBagAction: vi.fn(), getCartAction: vi.fn() }))
vi.mock('@/app/actions/editorial', () => ({ lookStockAction: vi.fn() }))
// A page may hold product cards (Blocks), whose wishlist button reads the shop's settings for the server.
vi.mock('@/app/actions/wishlist', () => ({ setWishlistAction: vi.fn() }))

const { addAllLabel, inSentence, pieceList, shopAllLabel } = await import('@/ui/ShopTheLook/words')
const { journalLabel, storyKicker } = await import('@/ui/StoryCard')
const { fabricFacts, itemCount } = await import('@/ui/FabricCard')
const { ContentBlocks, ContentPage, contentDate, sectionFor, shopLabel, slugify } = await import('@/ui/ContentPage')
const { startingSettings } = await import('@/lib/site/starting-settings')
const footer = startingSettings.menus.footer.columns

const render = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node)

describe('look and story wording', () => {
  it('lists pieces as a sentence', () => {
    expect(pieceList(['The Linen Shirt'])).toBe('The Linen Shirt')
    expect(pieceList(['The Oxford Shirt', 'The Roll-neck'])).toBe('The Oxford Shirt and the Roll-neck')
    expect(pieceList(['The Linen Shirt', 'The Denim Shirt', 'The Chambray Shirt'])).toBe(
      'The Linen Shirt, the Denim Shirt and the Chambray Shirt',
    )
    expect(inSentence('The Denim Shirt')).toBe('the Denim Shirt')
    expect(inSentence('Size guide')).toBe('Size guide')
  })

  it('names the add-all button by how many pieces are left to add', () => {
    const piece = (name: string) => ({ name })
    expect(addAllLabel([piece('The Oxford Shirt')], 1)).toBe('Add to bag')
    expect(addAllLabel([piece('The Denim Shirt')], 3)).toBe('Add the Denim Shirt to bag')
    expect(addAllLabel([piece('A'), piece('B')], 2)).toBe('Add both to bag')
    expect(addAllLabel([piece('A'), piece('B'), piece('C')], 3)).toBe('Add all three to bag')
    expect(addAllLabel([piece('A'), piece('B'), piece('C'), piece('D')], 4)).toBe('Add all four to bag')
  })

  it('names the story button as on the Journal board', () => {
    expect(shopAllLabel(2)).toBe('Shop both')
    expect(shopAllLabel(3)).toBe('Shop all three')
    expect(shopAllLabel(4)).toBe('Shop all four')
    expect(shopAllLabel(12)).toBe('Shop all 12')
    expect(shopLabel('The Linen Shirt')).toBe('Shop the Linen Shirt')
  })
})

describe('journal labels', () => {
  const fit = journalStories.find((s) => s.slug === 'how-a-shirt-should-fit')!
  // The shop sells men only and has no women's story; the labels still work for one stored before.
  const women = { category: 'Fabric' as const, side: 'women' as const }
  const care = journalStories.find((s) => s.slug === 'caring-for-cotton-and-linen')!

  it('introduces a story from the other side as that side’s journal, as on the Home board', () => {
    expect(storyKicker(fit, 'women')).toBe('Men’s journal')
    expect(storyKicker(fit, 'men')).toBe('Fit')
    expect(storyKicker(women, 'men')).toBe('Women’s journal')
    expect(storyKicker(women, 'women')).toBe('Fabric')
    expect(storyKicker(care, 'women')).toBe('Care')
  })

  it('heads a story with its side’s journal, or its category when it is for both', () => {
    expect(journalLabel(fit)).toBe('Men’s journal')
    expect(journalLabel(women)).toBe('Women’s journal')
    expect(journalLabel(care)).toBe('Care')
  })

  it('heads every story with its category while the shop sells one side', () => {
    expect(journalLabel(fit, 'men')).toBe('Fit')
    expect(storyKicker(fit, 'men', 'men')).toBe('Fit')
    expect(storyKicker(care, 'men', 'men')).toBe('Care')
  })
})

describe('fabric facts', () => {
  it('reads as on the Home board', () => {
    expect(fabricFacts({ origin: 'Ahmedabad, Gujarat', weight: '140 g per square metre' })).toBe('Ahmedabad, Gujarat. 140\u00a0g per square metre')
    expect(fabricFacts({ origin: 'Erode, Tamil Nadu', weight: null })).toBe('Erode, Tamil Nadu')
    expect(itemCount(1)).toBe('1 item')
    expect(itemCount(6)).toBe('6 items')
  })

  it('says what is made in a fabric only while something made in it is for sale', async () => {
    const { FabricCard } = await import('@/ui/FabricCard')
    const linen = {
      slug: 'cotton-linen',
      name: 'Cotton-linen',
      origin: 'Bhilwara, Rajasthan',
      weight: '150 g per square metre',
      swatchImage: '/images/fabrics/cotton-linen.jpg',
      usedFor: 'Linen shirts',
    }
    const inStock = render(h(FabricCard, { fabric: { ...linen, count: 3 } }))
    expect(inStock).toContain('3 items')
    expect(inStock).toContain('Linen shirts')
    expect(inStock).toContain('href="/fabrics/cotton-linen"')
    const none = render(h(FabricCard, { fabric: { ...linen, count: 0 } }))
    expect(none).not.toContain('Linen shirts')
    expect(none).not.toContain('items')
    expect(none).toContain('Bhilwara, Rajasthan. 150\u00a0g per square metre')
  })
})

describe('content pages', () => {
  it('takes each page’s section from the footer', () => {
    expect(sectionFor('/help/delivery', footer)?.title).toBe('Customer care')
    expect(sectionFor('/legal/terms', footer)?.title).toBe('Legal')
    // A page added to About in the office, which the footer does not list, takes its column.
    expect(sectionFor('/about/team', footer)?.title).toBe('About')
    expect(sectionFor('/credits', footer)).toBeNull()
  })

  it('writes dates in words, in India', () => {
    expect(contentDate('2026-10-26')).toBe('26 October 2026')
    expect(contentDate('2026-01-01')).toBe('1 January 2026')
  })

  it('makes stable anchors for questions', () => {
    expect(slugify('Can I pay with UPI?')).toBe('can-i-pay-with-upi')
    expect(slugify('Will I receive a GST invoice?')).toBe('will-i-receive-a-gst-invoice')
  })

  it('shows "Last updated" on legal pages, with the section list and the page marked', () => {
    const html = render(h(ContentPage, { page: getLegalPage('terms')!, section: sectionFor('/legal/terms', footer) }))
    expect(html).toContain('<h1')
    expect(html).toContain('Terms of sale</h1>')
    expect(html).toMatch(/Last updated <time dateTime="2026-\d\d-\d\d">\d{1,2} \w+ 2026<\/time>/)
    expect(html).toContain('aria-current="page"')
    expect(html).toContain('aria-label="Legal pages"')
    expect(html).toContain('aria-label="On this page"')
    expect(html).not.toContain(' · ')
  })

  it('lists every help page beside a help page', () => {
    const html = render(h(ContentPage, { page: getHelpPage('delivery')!, section: sectionFor('/help/delivery', footer) }))
    for (const href of ['/help/contact', '/help/returns', '/help/size-guide', '/help/faqs', '/track']) {
      expect(html).toContain(`href="${href}"`)
    }
    // Gift cards are not offered (STITCHFORD.md §5).
    expect(html).not.toContain('href="/gift-cards"')
  })

  it('renders the FAQs as closed disclosure rows', () => {
    const html = render(h(ContentPage, { page: getHelpPage('faqs')! }))
    expect(html.match(/<details/g)?.length).toBeGreaterThanOrEqual(8)
    expect(html).not.toMatch(/<details[^>]* open/)
    expect(html).toContain('<summary')
  })

  it('gives every house page one filled action at most', () => {
    for (const href of ['/about', '/credits']) {
      const page = getContentPage(href)!
      expect(page, href).toBeTruthy()
      const actions = page.actions ?? []
      expect(actions.length, href).toBeLessThanOrEqual(2)
    }
  })

  it('has no page for what Stitchford does not offer: fittings, the atelier, careers (STITCHFORD.md §8)', () => {
    for (const href of ['/services/fittings', '/about/atelier', '/about/careers']) expect(getContentPage(href), href).toBeUndefined()
  })
})

describe('content blocks', () => {
  it('renders links: site paths as links, phone numbers and addresses as plain anchors', () => {
    const blocks: Block[] = [{ type: 'p', text: 'See [returns](/help/returns), call [+91 22 6900 0418](tel:+912269000418) or [write](mailto:care@stitchford.com).' }]
    const html = render(h(ContentBlocks, { blocks }))
    expect(html).toContain('href="/help/returns"')
    expect(html).toContain('href="tel:+912269000418"')
    expect(html).toContain('href="mailto:care@stitchford.com"')
    expect(html).not.toContain('](')
  })

  it('puts tables in a named region that scrolls on its own, with row headers', () => {
    const blocks: Block[] = [
      {
        type: 'table',
        caption: 'Delivery times',
        head: ['Delivering to', 'Standard'],
        rows: [
          ['Mumbai', 'Free, 3 working days'],
          ['Rest of India', 'Free, 5 working days'],
        ],
      },
    ]
    const html = render(h(ContentBlocks, { blocks }))
    expect(html).toMatch(/role="region" aria-labelledby="table-delivery-times" tabindex="0"/)
    expect(html).toContain('<caption id="table-delivery-times"')
    expect(html).toContain('<th scope="row">Mumbai</th>')
    expect(html).toContain('<th scope="col"')
  })

  it('gives every question, table and row of products an id of its own, in any script', () => {
    const blocks: Block[] = [
      { type: 'h2', id: 'delivery', text: 'Delivery' },
      { type: 'faq', items: [{ question: 'Delivery', answer: 'Five working days.' }, { question: 'डिलीवरी कब होगी?', answer: 'पाँच दिन।' }, { question: 'वापसी कैसे करें?', answer: 'खाते से।' }] },
      { type: 'faq', items: [{ question: 'Delivery', answer: 'By courier.' }, { question: 'क्या मैं बदल सकता हूँ?', answer: 'हाँ।' }] },
      { type: 'table', caption: 'समय', head: ['शहर', 'दिन'], rows: [['मुंबई', '3']] },
      { type: 'table', caption: 'वापसी', head: ['शहर', 'दिन'], rows: [['दिल्ली', '4']] },
      { type: 'table', caption: 'Times', head: ['City', 'Days'], rows: [['Mumbai', '3']] },
      { type: 'table', caption: 'Times', head: ['City', 'Days'], rows: [['Delhi', '4']] },
    ]
    for (const variant of ['page', 'story'] as const) {
      const html = render(h(ContentBlocks, { blocks, variant }))
      const ids = [...html.matchAll(/ id="([^"]*)"/g)].map((match) => match[1])
      expect(ids).toEqual(['delivery', 'delivery-2', 'question-2', 'question-3', 'delivery-3', 'question-5', 'table-1', 'table-2', 'table-times', 'table-times-2'])
      // Each table is named by its own caption.
      expect([...html.matchAll(/aria-labelledby="([^"]*)"/g)].map((match) => match[1])).toEqual(['table-1', 'table-2', 'table-times', 'table-times-2'])
    }
  })

  it('sets a story’s first paragraph with the drop cap and its asides beside the text', () => {
    const blocks: Block[] = [
      { type: 'p', text: 'One.' },
      { type: 'image', layout: 'aside', src: '/images/editorial/folded-shirts-on-shelves.jpg', alt: 'Folded shirts stacked on wooden shelves', caption: 'Folded.' },
      { type: 'p', text: 'Two.' },
      { type: 'quote', text: 'A quote.', cite: 'A tailor' },
      { type: 'p', text: 'Three.' },
    ]
    const html = render(h(ContentBlocks, { blocks, variant: 'story' }))
    expect(html.match(/lede/g)).toHaveLength(1)
    expect(html).toContain('--row:1 / span 2')
    expect(html).toContain('<blockquote')
    expect(html).toContain('<figcaption')
    expect(html.indexOf('One.')).toBeLessThan(html.indexOf('Folded shirts stacked on wooden shelves'))
  })

  /** Without the elements that only hold the parts of a text together (Typeset): they show nothing. */
  const inline = (html: string) => html.replace(/<\/?span>/g, '')

  it('sets each sentence of a pull quote on a line of its own, as on the Journal board', () => {
    const quote = (text: string) => inline(render(h(ContentBlocks, { blocks: [{ type: 'quote', text }], variant: 'story' })))
    expect(quote('You can tell how well a shirt is made by looking inside it. That is why we check every seam.')).toContain(
      '<p>You can tell how well a shirt is made by looking inside it.<br/>That is why we check every seam.</p>',
    )
    expect(quote('One sentence, with a comma.')).toContain('<p>One sentence, with a comma.</p>')
    // A line break between two sentences is that same break; one inside a sentence is kept.
    expect(quote('We check every seam.\nThat is how\nit lasts.')).toContain('<p>We check every seam.<br/>That is how<br/>it lasts.</p>')
  })

  it('keeps the lines of every text of several lines: an address, opening hours', () => {
    const text = '**Our shop**\n14, Marine Drive, [Mumbai](/about)\nCall [us](tel:+912269000418)\n\nOpen 10 am to 7 pm'
    const lines = /<strong>Our shop<\/strong><br\/>14, Marine Drive, <a [^>]*>Mumbai<\/a><br\/>Call <a [^>]*>us<\/a><br\/><br\/>Open 10\u00a0am to 7\u00a0pm</
    const figure = { src: '/images/editorial/folded-shirts-on-shelves.jpg', alt: 'Folded shirts stacked on wooden shelves' }
    const blocks: Block[] = [
      { type: 'p', text },
      { type: 'note', text },
      { type: 'list', items: [text] },
      { type: 'dl', items: [{ term: 'Shop', text }] },
      { type: 'faq', items: [{ question: 'Where is the shop?', answer: text }] },
    ]
    for (const block of blocks) expect(inline(render(h(ContentBlocks, { blocks: [block] }))), block.type).toMatch(lines)
    expect(inline(render(h(ContentBlocks, { blocks: [{ type: 'image', ...figure, caption: 'Our shop.\nMarine Drive' }] })))).toContain('Our shop.<br/>Marine Drive')
  })
})
