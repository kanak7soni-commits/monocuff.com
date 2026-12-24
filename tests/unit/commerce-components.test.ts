/**
 * The wave-two commerce components rendered to HTML: names, states and spoken text are wired as
 * the component contract (src/ui/README.md) requires. Server Actions are replaced with stubs.
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { STARTING_LOW_STOCK } from '@/lib/product-display'

vi.mock('@/app/actions/wishlist', () => ({ setWishlistAction: vi.fn() }))
vi.mock('@/app/actions/subscriptions', () => ({ notifyMeAction: vi.fn(async () => ({ ok: true, message: '' })) }))
vi.mock('@/app/actions/checkout', () => ({ checkPinAction: vi.fn() }))

const { ProductCard } = await import('@/ui/ProductCard')
const { ProductGrid, ProductGridRow } = await import('@/ui/ProductGrid')
const { WishlistButton } = await import('@/ui/WishlistButton')
const { ask, knownState, seed } = await import('@/ui/WishlistButton/record')
const { SizePicker } = await import('@/ui/SizePicker')
const { ColourPicker } = await import('@/ui/ColourPicker')
const { TrackingTimeline } = await import('@/ui/TrackingTimeline')
const { MeasurementsPanel, ProductGallery } = await import('@/ui/ProductGallery')
const { NotifyMe } = await import('@/ui/NotifyMe')
const { SizeGuideDrawer } = await import('@/ui/SizeGuideDrawer')
const { ShopChoicesProvider } = await import('@/ui/ShopChoices')

const inkCoat = {
  id: 1,
  slug: 'the-pinstripe-shirt',
  href: '/products/the-pinstripe-shirt',
  name: 'The Pinstripe Shirt',
  fabricLine: 'in cotton poplin',
  side: 'women' as const,
  price: 68_500_00,
  priorPrice: null,
  label: 'New season',
  image: { src: '/images/products/pinstripe-shirt/1-full-length.jpg', width: 1600, height: 2400, alt: 'The Pinstripe Shirt in navy, laid flat, seen from the front' },
  hoverImage: { src: '/images/products/pinstripe-shirt/6-fog-full-length.jpg', width: 1600, height: 2400, alt: 'The Pinstripe Shirt in the fog' },
  colours: [
    { name: 'Ink', hex: '#22273A' },
    { name: 'Olive', hex: '#5B5E45' },
    { name: 'Tobacco', hex: '#9A7A55' },
  ],
  colourId: 11,
  soldOut: false,
  rating: null,
  reviewCount: 0,
}

const count = (html: string, pattern: RegExp) => (html.match(pattern) ?? []).length

describe('ProductCard', () => {
  const html = renderToStaticMarkup(h(ProductCard, { product: inkCoat, stockLine: 'Only 2 left in M' }))

  it('is one link to the product, named by its words, with the heart outside it', () => {
    expect(count(html, /<a /g)).toBe(1)
    expect(html).toContain('href="/products/the-pinstripe-shirt"')
    const link = html.slice(html.indexOf('<a '), html.indexOf('</a>'))
    // The link holds the words in reading order; the photograph and the heart are outside it.
    expect(link.replace(/<[^>]+>/g, '')).toMatch(/^New season\s*The Pinstripe Shirt in cotton poplin\s*₹68,500\s*3 colours\s*Only 2 left in M$/)
    expect(link).not.toContain('<img')
    expect(link).not.toContain('<button')
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*aria-label="Add the Pinstripe Shirt in Ink to your wishlist"/)
  })

  it('shows the label, name, fabric, price, colours and stock line', () => {
    expect(html).toContain('New season')
    expect(html).toContain('The Pinstripe Shirt')
    expect(html).toContain('in cotton poplin')
    expect(html).toContain('₹68,500')
    expect(html).toContain('3 colours')
    expect(html).toContain('Only 2 left in M')
  })

  it('describes the photograph and keeps the second view out of the reading order', () => {
    expect(html).toContain('alt="The Pinstripe Shirt in navy, laid flat, seen from the front"')
    expect(html).toContain('alt=""')
    expect(html).toMatch(/sizes="\(min-width: 1440px\) 422px/)
  })

  it('shows its customers’ average once there are reviews, read as a sentence', () => {
    expect(html).not.toContain('Rated')
    const rated = renderToStaticMarkup(h(ProductCard, { product: { ...inkCoat, rating: 46, reviewCount: 1_204 }, stockLine: 'Only 2 left in M' }))
    const link = rated.slice(rated.indexOf('<a '), rated.indexOf('</a>'))
    expect(link.replace(/<[^>]+>/g, '')).toMatch(/3 colours\s*Rated 4\.6 out of 5 from 1,204 reviews\s*4\.6 \(1,204\)\s*Only 2 left in M$/)
    // The figures beside the star are drawn for the eye: the sentence says them.
    expect(link).toMatch(/<span aria-hidden="true">4\.6 <span class="[^"]*">\(<span class="num">1<\/span>,<span class="num">204<\/span>\)/)
    // A rating holds a point, which tabular figures would set a figure's width apart ("4 . 6").
    expect(link).not.toContain('<span class="num">4.6')
  })

  it('reads a sale as "Sale price ₹47,950, was ₹68,500"', () => {
    const sale = renderToStaticMarkup(h(ProductCard, { product: { ...inkCoat, price: 47_950_00, priorPrice: 68_500_00, label: 'Sale' } }))
    expect(sale).toContain('Sale price')
    expect(sale).toContain('₹47,950')
    expect(sale).toContain('₹68,500')
  })

  it('shows the saved state when it is in the wishlist', () => {
    const saved = renderToStaticMarkup(h(ProductCard, { product: inkCoat, inWishlist: true }))
    expect(saved).toMatch(/aria-pressed="true"[^>]*aria-label="Remove the Pinstripe Shirt in Ink from your wishlist"/)
  })
})

describe('ProductGrid', () => {
  it('is a list, with full-width rows', () => {
    const html = renderToStaticMarkup(
      h(ProductGrid, {
        columns: { desktop: 4 },
        label: 'You may also like',
        children: [h('span', { key: 'a' }, 'a'), h(ProductGridRow, { key: 'row', children: h('span', null, 'wide') })],
      }),
    )
    expect(html).toMatch(/^<ul role="list"/)
    expect(html).toContain('aria-label="You may also like"')
    expect(count(html, /<li /g)).toBe(2)
    expect(html).toContain('--cols-desktop:4')
  })
})

describe('WishlistButton', () => {
  const choice = { colourId: 11 }

  it('as the square beside Add to bag, is named after the product and pressed when saved', () => {
    const html = renderToStaticMarkup(h(WishlistButton, { productId: 1, productName: 'The Linen Shirt', initiallySaved: true, choice, variant: 'square' }))
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*aria-label="Remove the Linen Shirt from your wishlist"/)
    expect(html).toContain('width="20"')
  })

  it('as the buy box button, names itself by its visible words', () => {
    const off = renderToStaticMarkup(h(WishlistButton, { productId: 1, productName: 'The Pinstripe Shirt', initiallySaved: false, choice, variant: 'button' }))
    expect(off).toContain('aria-pressed="false"')
    expect(off).toContain('Add to wishlist')
    const on = renderToStaticMarkup(h(WishlistButton, { productId: 1, productName: 'The Pinstripe Shirt', initiallySaved: true, choice, variant: 'button' }))
    expect(on).toContain('aria-pressed="true"')
    expect(on).toContain('In your wishlist')
  })
})

describe('what every heart on a page goes by', () => {
  const [white, pink] = ['1-11', '1-12']
  const saved = async () => ({ ok: true, saved: true })
  const refused = async () => ({ ok: false, message: 'This item is no longer available.' })

  it('is one record for a product in a colour, apart from its other colours', async () => {
    expect(knownState(white)).toBeUndefined()
    seed([pink])
    expect([knownState(white), knownState(pink)]).toEqual([false, true])
    await ask(white, true, saved)
    expect([knownState(white), knownState(pink)]).toEqual([true, true])
    await ask(pink, false, async () => ({ ok: true, saved: false }))
    expect([knownState(white), knownState(pink)]).toEqual([true, false])
  })

  it('shows what was asked for at once, one press at a time, and fresh data from the server after it', async () => {
    seed([])
    let answer: (value: { ok: boolean }) => void = () => {}
    const pressed = ask(white, true, () => new Promise<{ ok: boolean }>((resolve) => (answer = resolve)))
    expect(knownState(white)).toBe(true)
    // The other heart for it, pressed meanwhile, sends nothing.
    const again = vi.fn(saved)
    expect(await ask(white, false, again)).toBeNull()
    expect(again).not.toHaveBeenCalled()
    // What the server held before the press does not undo it.
    seed([])
    expect(knownState(white)).toBe(true)
    answer({ ok: true })
    expect(await pressed).toEqual({ ok: true })
    seed([])
    expect(knownState(white)).toBe(false)
  })

  it('is not saved when it was refused, and as it was when nothing came back', async () => {
    seed([pink])
    expect(await ask(white, true, refused)).toMatchObject({ ok: false })
    expect(knownState(white)).toBe(false)
    await expect(ask(pink, false, async () => Promise.reject(new Error('offline')))).rejects.toThrow('offline')
    expect(knownState(pink)).toBe(true)
  })
})

describe('SizePicker', () => {
  const sizes = [
    { size: 'S', variantId: 1, stock: 4 },
    { size: 'M', variantId: 2, stock: 6 },
    { size: 'L', variantId: 3, stock: 2 },
    { size: 'XL', variantId: 4, stock: 0 },
    { size: 'XXL', variantId: 5, stock: 3 },
  ]

  it('is a named group of size buttons with stock in words', () => {
    const html = renderToStaticMarkup(h(SizePicker, { sizes, system: 'shirt', value: null, onChange: () => {}, onGuide: () => {} }))
    expect(html).toMatch(/role="group" aria-labelledby="[^"]+-label"/)
    expect(count(html, /aria-pressed="false"/g)).toBe(5)
    expect(html).toContain('Only 2 left')
    expect(html).toContain('Sold out')
    expect(html).toContain('Sizes S (38) to XXL (46) fit a chest of 36½ to 46 in.')
    expect(html).toMatch(/aria-haspopup="dialog"[^>]*>.*Size guide/)
    expect(html).toContain('Size XL is sold out.')
  })

  it('shows the chosen size in the label and converts it', () => {
    const html = renderToStaticMarkup(h(SizePicker, { sizes, system: 'shirt', value: 'M', onChange: () => {} }))
    expect(html).toContain('Size<span')
    expect(html).toContain(': M</span>')
    expect(html).toContain('M (40) fits a chest of 38½ to 40 in (98 to 102 cm).')
    expect(count(html, /aria-pressed="true"/g)).toBe(1)
  })

  it('announces the error by the label', () => {
    const html = renderToStaticMarkup(h(SizePicker, { sizes, system: 'shirt', value: null, onChange: () => {}, error: 'Please choose a size.' }))
    expect(html).toMatch(/role="alert"[^>]*>.*Please choose a size\./)
  })

  it('opens Notify me for a chosen sold-out size', () => {
    const html = renderToStaticMarkup(h(SizePicker, { sizes, system: 'shirt', value: 'XL', onChange: () => {} }))
    expect(html).toContain('Email address or mobile number')
    expect(html).toContain('Size XL is sold out. Enter your email address or mobile number and we will notify you when it is back in stock.')
  })
})

describe('NotifyMe', () => {
  it('asks for an email address or mobile number, with a label and a hint', () => {
    const html = renderToStaticMarkup(h(NotifyMe, { variantId: 4, size: 'L' }))
    expect(html).toMatch(/<label for="([^"]+)"[^>]*>Email address or mobile number<\/label>/)
    const id = html.match(/<label for="([^"]+)"/)?.[1]
    expect(html).toMatch(new RegExp(`<input[^>]*id="${id}"[^>]*autocomplete="email"`, 'i'))
    expect(html).toContain('No account is required.')
  })
})

describe('ColourPicker', () => {
  it('names the colour shown in the legend and presses its swatch', () => {
    const html = renderToStaticMarkup(
      h(ColourPicker, {
        colours: [
          { id: 1, name: 'Ink', hex: '#22273A' },
          { id: 2, name: 'Olive', hex: '#5B5E45', soldOut: true },
        ],
        value: 1,
        onChange: () => {},
      }),
    )
    expect(html).toMatch(/<legend[^>]*>Colour: <span[^>]*>Ink<\/span><\/legend>/)
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*Ink/)
    expect(html).toContain('Sold out')
  })

  it('asks for the fabric’s photograph at the size its swatches show, never as it was uploaded', () => {
    const colours = [
      { id: 1, name: 'Ink', hex: '#22273A' },
      { id: 2, name: 'Olive', hex: '#5B5E45' },
    ]
    const picture = (swatchImage: string) => {
      const html = renderToStaticMarkup(h(ColourPicker, { colours, value: 1, onChange: () => {}, swatchImage }))
      return new Set([...html.matchAll(/--cloth:url\(&quot;(.*?)&quot;\)/g)].map((found) => found[1]!.replaceAll('&amp;', '&')))
    }
    const [asked, ...others] = picture('/images/fabrics/oxford-cotton.jpg')
    expect(others).toEqual([])
    const address = new URL(asked!, 'http://shop.test')
    expect(address.pathname).toBe('/_next/image')
    expect(address.searchParams.get('url')).toBe('/images/fabrics/oxford-cotton.jpg')
    expect(Number(address.searchParams.get('w'))).toBeLessThanOrEqual(828)
    // A drawing is sent as it is: the image service takes photographs only.
    expect([...picture('/images/fabrics/weave.svg')]).toEqual(['/images/fabrics/weave.svg'])
  })

  it('shows one colour without a control', () => {
    const html = renderToStaticMarkup(h(ColourPicker, { colours: [{ id: 9, name: 'Olive', hex: '#5B5E45' }], value: 9, onChange: () => {} }))
    expect(html).not.toContain('<button')
    expect(html).toContain('Olive')
  })
})

describe('TrackingTimeline', () => {
  it('marks the latest update and sets times in tabular figures', () => {
    const html = renderToStaticMarkup(
      h(TrackingTimeline, {
        events: [
          { at: '2026-10-21T13:10:00Z', label: 'Order placed' },
          { at: '2026-10-26T02:42:00Z', label: 'Arrived at the Mumbai hub', location: 'Andheri East' },
        ],
        now: new Date('2026-10-26T05:30:00Z'),
      }),
    )
    expect(html).toContain('Tracking updates')
    expect(html).toMatch(/aria-current="step"[^>]*>.*Arrived at the Mumbai hub/)
    // "am" stays on the line of its hour.
    expect(html).toContain('Today, <span class="num">8</span>:<span class="num">12</span>\u00a0am')
    expect(html).toContain(', completed')
    expect(html).toContain(', to come')
    expect(count(html, /<li /g)).toBe(4)
  })
})

describe('ProductGallery', () => {
  const photo = (name: string, caption: string | null, role = 'gallery') => ({
    src: `/images/products/pinstripe-shirt/${name}.jpg`,
    width: 1600,
    height: 2400,
    alt: `The Pinstripe Shirt, ${name}`,
    caption,
    role,
  })
  const captions = (html: string) => [...html.matchAll(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/g)].map((m) => m[1]!)
  const note = 'The model is 5 ft 10 in (177 cm) and wears size S.'

  it('sets what the frame shows in ink and the model note after it in muted', () => {
    const html = renderToStaticMarkup(
      h(ProductGallery, {
        productName: 'The Pinstripe Shirt',
        modelNote: note,
        images: [photo('front', 'Front view.', 'main'), photo('length', 'Full length. On the model, it falls to the lower calf.')],
      }),
    )
    const [main, second] = captions(html)
    expect(main).toMatch(new RegExp(`^<span class="[^"]*">Front view\\.</span> ${note.replace(/[.()]/g, '\\$&')}$`))
    expect(second).toMatch(/^<span class="[^"]*">Full length\.<\/span> On the model, it falls to the lower calf\.$/)
  })

  it('keeps the model note muted on a photograph with no caption of its own', () => {
    const html = renderToStaticMarkup(
      h(ProductGallery, { productName: 'The Linen Shirt', modelNote: note, images: [photo('main', null, 'main'), photo('front', 'Front view.')] }),
    )
    expect(captions(html)[0]).toBe(note)
  })

  it('gives a single photograph the whole gallery, with no thumbnails or count beside it', () => {
    const single = renderToStaticMarkup(
      h(ProductGallery, { productName: 'The Denim Shirt', images: [{ ...photo('main', 'Full length.', 'main'), width: 1600, height: 2000 }] }),
    )
    expect(single).toMatch(/<section aria-label="Images of the Denim Shirt" class="[^"]*single/)
    expect(single).not.toContain('role="group"')
    expect(single).toContain('--frame-ratio:1600 / 2000')
    // Requested at the width it is shown: the whole phone screen, both columns from 1080 px.
    expect(single).toContain('sizes="(min-width: 1440px) 760px, (min-width: 1080px) 54vw, (min-width: 768px) 48vw, 100vw"')

    const two = renderToStaticMarkup(h(ProductGallery, { productName: 'The Pinstripe Shirt', images: [photo('front', null, 'main'), photo('back', null)] }))
    expect(two).not.toMatch(/class="[^"]*single/)
    expect(two).toContain('role="group" aria-label="Images"')
    expect(two).not.toContain('--frame-ratio')
  })
})

describe('MeasurementsPanel', () => {
  it('lists the garment laid flat for a size', () => {
    const html = renderToStaticMarkup(
      h(MeasurementsPanel, { size: 'S', measurements: [{ label: 'Chest, measured flat', point: 'A', bySize: { S: 56 } }] }),
    )
    expect(html).toContain('Measurements, size S')
    expect(html).toContain('<span class="num">56</span> cm')
  })
})

describe('SizeGuideDrawer', () => {
  const measurements = [
    { label: 'Chest, laid flat', point: 'A', bySize: { S: 51, M: 53.5, L: 56, XL: 58.5, XXL: 61, '3XL': 63.5 } },
    { label: 'Length, centre back', point: 'B', bySize: { S: 72, M: 74, L: 76, XL: 78, XXL: 79, '3XL': 80 } },
  ]
  const base = {
    open: false,
    onClose: () => {},
    productName: 'The Oxford Shirt',
    system: 'shirt' as const,
    sizes: ['S', 'M', 'L', 'XL', 'XXL', '3XL'],
    measurements,
    model: { heightCm: 180, size: 'M' },
    garment: 'Shirt',
    help: { whatsappHref: 'https://wa.me/918049000418', phone: '+91 80 4900 0418', phoneHref: 'tel:+918049000418' },
  }

  it('ends with a chat with us on WhatsApp, and offers no video fitting, client advisor or alterations (STITCHFORD.md §8)', () => {
    const html = renderToStaticMarkup(h(SizeGuideDrawer, { ...base, selected: 'M' }))
    expect(html).toContain('Chat with us on WhatsApp')
    expect(html).toContain('href="https://wa.me/918049000418"')
    expect(html).not.toMatch(/fitting|advisor|alteration|complimentary/i)
  })

  it('charts the sizes with the shirt laid flat, in inches, and marks the size chosen', () => {
    const html = renderToStaticMarkup(h(SizeGuideDrawer, { ...base, selected: 'M' }))
    expect(html).toContain('All measurements in inches')
    expect(html).toContain('Shirt measurements, laid flat')
    expect(html).toContain('Drawing of the shirt laid flat with a tape measure across the chest, marked A for chest and B for length')
    // A T-shirt keeps its capital inside a sentence.
    const tee = renderToStaticMarkup(h(SizeGuideDrawer, { ...base, garment: 'T-shirt' }))
    expect(tee).toContain('T-shirt measurements, laid flat')
    expect(tee).toContain('Drawing of the T-shirt laid flat with a tape measure')
    expect(html).toMatch(/M<span class="visually-hidden"> \(your size\)<\/span>/)
    expect(html).toContain('<b class="')
    expect(html).toContain('across the front, from armpit to armpit.')
    expect(html).toContain('from the centre back of the collar to the hem.')
    // Tabular figures on the digits only: the half and the dash keep their own widths ("38½–40", not "38 ½ – 40").
    expect(html).toContain('<span class="num">38</span>½–<span class="num">40</span>')
    expect(html).not.toMatch(/class="num">38½–40</)
  })

  it('finds a size from the size usually worn and the fit, and offers to choose it', () => {
    const html = renderToStaticMarkup(h(SizeGuideDrawer, { ...base, stock: { S: 4, M: 6, L: 2, XL: 0, XXL: 3, '3XL': 1 }, onChoose: () => {} }))
    expect(html).toContain('Find your size')
    expect(html).toMatch(/role="group" aria-labelledby="[^"]+"[^>]*><span[^>]*>Your usual size/)
    // The model's size is the starting point, with its Indian size beneath; Regular is pressed.
    expect(html).toMatch(/aria-pressed="true"[^>]*><span>M<\/span><span[^>]*>40<\/span>/)
    expect(html).toMatch(/aria-pressed="true"[^>]*>Regular/)
    expect(html).toMatch(/role="status"[^>]*><b[^>]*>We recommend size M\.<\/b><\/div>/)
    expect(html).toContain('Choose size M')
    // Before a size is chosen, the chart marks the size recommended.
    expect(html).toMatch(/M<span class="visually-hidden"> \(recommended\)<\/span>/)
    // A shirt finishes well above the knee, so height changes nothing and is not asked.
    expect(html).not.toContain('Your height')
  })

  it('asks for height, and says where the hem falls, only for a piece long enough for the knee to be a guide', () => {
    const long = [{ label: 'Length, centre back', point: 'B', bySize: { S: 108, M: 110, L: 112, XL: 114, XXL: 116, '3XL': 118 } }]
    const html = renderToStaticMarkup(h(SizeGuideDrawer, { ...base, measurements: long, onChoose: () => {} }))
    expect(html).toMatch(/<label[^>]*>Your height<\/label>/)
    expect(html).toContain('5 ft 9 in to 5 ft 11 in (175 to 180 cm)')
    expect(html).toMatch(/We recommend size M\.<\/b><span>It will finish just below your knee\.<\/span>/)
  })

  it('names the right size when it is sold out, with how to be notified of it', () => {
    const stock = { S: 4, M: 6, L: 2, XL: 0, XXL: 3, '3XL': 0 }
    const html = renderToStaticMarkup(h(SizeGuideDrawer, { ...base, selected: '3XL', stock, onChoose: () => {} }))
    expect(html).toMatch(/We recommend size 3XL, which is currently sold out in this colour\.<\/b><span>To be notified when it is back in stock, please choose this size\.<\/span>/)
    expect(html).toContain('Choose size 3XL')
    // Where the store offers no Notify me, nothing is said of it.
    const choices = { low: STARTING_LOW_STOCK, notify: false, guests: true, percentOff: false, sends: { sms: true, email: true } }
    const plain = renderToStaticMarkup(h(ShopChoicesProvider, { choices, children: h(SizeGuideDrawer, { ...base, selected: '3XL', stock, onChoose: () => {} }) }))
    expect(plain).toContain('which is currently sold out in this colour.')
    expect(plain).not.toContain('Notify me')
  })

  it('writes the product’s note in the unit of the table, and goes no larger in a relaxed cut', () => {
    const html = renderToStaticMarkup(h(SizeGuideDrawer, { ...base, selected: 'M', fitNote: 'The shirt is 9 to 13 cm bigger around the chest.', relaxedCut: true, onChoose: () => {} }))
    expect(html).toContain('All measurements in inches')
    expect(html).toContain('The shirt is 3½ to 5 inches bigger around the chest.')
  })

  it('leaves out the button with nothing to choose into', () => {
    const html = renderToStaticMarkup(h(SizeGuideDrawer, { ...base, measurements: [measurements[0]!] }))
    expect(html).toContain('Find your size')
    expect(html).not.toContain('Your height')
    expect(html).not.toContain('Choose size')
  })

  it('has no chart and no size finder for a piece in one size', () => {
    const html = renderToStaticMarkup(h(SizeGuideDrawer, { ...base, system: 'one-size' as const, sizes: ['One size'], measurements: null, model: null }))
    expect(html).not.toContain('Find your size')
    expect(html).not.toContain('All measurements in')
  })
})
