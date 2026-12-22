/**
 * The starting catalogue (design/STITCHFORD.md §4): five shirt types with ten shirts in twenty-eight
 * colours, the T-shirts section (§4.6: three T-shirts in nine colours, hidden until the owner shows
 * it in Catalogue, Categories), and the six fabrics they are made of. Prices are in rupees here for
 * readability and converted to paise by the seed script. The products, stock and photographs are
 * stand-ins (DESIGN.md §16) until the owner's range is photographed; the owner changes them in the
 * office.
 */

import type { CareInstruction, ProductDetails } from '../db/schema'
import type { GstRule } from '@/lib/gst'
import { slugify } from '@/lib/admin-products'
import type { SizeSystem } from '@/lib/sizes'

export interface SeedImage {
  src: string
  alt: string
  role: 'main' | 'alternate' | 'gallery' | 'detail' | 'flat'
  caption?: string
  /** The colour the photograph shows, by name; none for the technical drawing, which shows the cut. */
  colour?: string
}

export interface SeedProduct {
  slug: string
  name: string
  fabricLine: string
  side: 'men'
  category: string
  fabric?: string
  priceRupees: number
  /** The regular price of a shirt on sale: the seed records that it was offered at it until two weeks before (its "was" price). */
  compareAtRupees?: number
  gstRule: GstRule
  hsn: string
  sizeSystem: SizeSystem
  sizes: string[]
  /** `stock` by size, in the order of `sizes`. Every colour carries every size. */
  colours: { name: string; hex: string; stock: number[] }[]
  summary: string
  details: ProductDetails
  label?: 'New season' | 'Bestseller'
  isNew?: boolean
  /** Average rating in tenths and the number of reviews: none until customers review (STITCHFORD.md §7). */
  rating?: number
  reviewCount?: number
  images: SeedImage[]
}

/** The sizes of both starting size charts, shirts and T-shirts (src/content/size-charts.ts), smallest first. */
export const SHIRT_SIZES = ['S', 'M', 'L', 'XL', 'XXL', '3XL']

const APPAREL: GstRule = { kind: 'apparel' }

/** HSN 6205 20 00, men's woven shirts of cotton; 6205 90 90, of other textiles (cotton-linen); 6109 10 00, T-shirts of knitted cotton. */
const HSN_COTTON = '62052000'
const HSN_OTHER = '62059090'
const HSN_T_SHIRT = '61091000'

/** Legal Metrology: goods made in India declare the month of manufacture. Stand-ins. */
const MADE = 'October 2026'
const MADE_NEW = 'November 2026'

/*
 * Where the shirts are cut and sewn is not stated: the brand package's sample (a Bengaluru workshop)
 * waits for the owner to confirm it before it reaches customer copy (DESIGN.md §16). Country of
 * origin (India) is the confirmed fact, on the neck label and under Product details.
 */

/** The care label of a cotton or cotton-linen garment, in the order a care label reads. */
function careLabel(wash = 'Machine wash at 30 °C', iron = 'Iron at medium heat'): CareInstruction[] {
  return [
    { symbol: 'machine-wash-30', label: wash },
    { symbol: 'do-not-bleach', label: 'Do not bleach' },
    { symbol: 'do-not-tumble', label: 'Do not tumble dry' },
    { symbol: 'line-dry-shade', label: 'Line dry in shade' },
    { symbol: 'iron-medium', label: iron },
    { symbol: 'do-not-dry-clean', label: 'Do not dry clean' },
  ]
}

const COTTON_CARE = careLabel()
const LINEN_CARE = careLabel('Machine wash at 30 °C', 'Iron at medium heat while damp')
const DENIM_CARE = careLabel('Machine wash at 30 °C, inside out')
const JERSEY_CARE = careLabel('Machine wash at 30 °C, inside out', 'Iron at medium heat, inside out')

const COTTON_NOTE = 'Wash with similar colours. Dry the shirt on a hanger, away from direct sunlight, so that it needs only light ironing.'
const JERSEY_NOTE = 'Wash with similar colours. Reshape the T-shirt while it is damp and dry it flat or on a line, away from direct sunlight.'

const REGULAR = 'Regular fit. We recommend your usual size.'
const RELAXED = 'Relaxed, boxy fit. We recommend your usual size, or one size down for a closer fit.'
const REGULAR_EASE = 'In your size, the shirt is 5 to 9 cm bigger around the chest than your body measurement, for a comfortable regular fit.'
const RELAXED_EASE = 'In your size, the shirt is 9 to 13 cm bigger around the chest than your body measurement, for a relaxed, boxy fit.'
const T_SHIRT_RELAXED = 'Relaxed fit. We recommend your usual size, or one size down for a closer fit.'
const T_SHIRT_EASE = 'In your size, the T-shirt is 5 to 9 cm bigger around the chest than your body measurement, for a comfortable regular fit.'
const T_SHIRT_RELAXED_EASE = 'In your size, the T-shirt is 12 to 16 cm bigger around the chest than your body measurement, for a relaxed fit.'

/**
 * A garment's measurements in centimetres, laid flat, against the four points on its technical
 * drawing: A chest (armpit to armpit), B length (a shirt's from the collar seam at the centre back
 * to the hem, a T-shirt's from the shoulder beside the neckline), C sleeve (shoulder seam to the end
 * of the cuff, or to the hem of a half or short sleeve), D shoulder.
 */
function measurements(chest: number[], length: number[], sleeve: number[], shoulder: number[], lengthFrom = 'centre back'): NonNullable<ProductDetails['measurements']> {
  const bySize = (values: number[]) => Object.fromEntries(SHIRT_SIZES.map((size, i) => [size, values[i]!]))
  return [
    { label: 'Chest, laid flat', point: 'A', bySize: bySize(chest) },
    { label: `Length, ${lengthFrom}`, point: 'B', bySize: bySize(length) },
    { label: 'Sleeve, from the shoulder seam', point: 'C', bySize: bySize(sleeve) },
    { label: 'Shoulder, seam to seam', point: 'D', bySize: bySize(shoulder) },
  ]
}

/** The shirt chart's garment (half its chest, laid flat), for the regular fits. */
const REGULAR_MEASUREMENTS = measurements([51, 53.5, 56, 58.5, 61, 63.5], [72, 74, 76, 78, 79, 80], [62, 63.5, 65, 65.5, 66, 66.5], [43, 44.5, 46, 47.5, 49, 50.5])
/** The boxy Cuban collar shirts: 4 cm more at the chest, a dropped shoulder, a shorter straight hem and half sleeves. */
const CUBAN_MEASUREMENTS = measurements([53, 55.5, 58, 60.5, 63, 65.5], [70, 71.5, 73, 74.5, 75.5, 76.5], [23, 23.5, 24, 24.5, 25, 25.5], [44.5, 46, 47.5, 49, 50.5, 52])
/** The T-shirt chart's garment, for the regular fits. */
const T_SHIRT_MEASUREMENTS = measurements([51, 53.5, 56, 58.5, 61, 63.5], [69, 71, 73, 75, 77, 78], [20, 21, 22, 23, 23.5, 24], [44.5, 46, 47.5, 49, 50.5, 52], 'from the shoulder')
/** The heavyweight T-shirt: 7 cm more around the chest, a dropped shoulder and a longer sleeve. */
const RELAXED_T_SHIRT_MEASUREMENTS = measurements([54.5, 57, 59.5, 62, 64.5, 67], [70, 72, 74, 76, 78, 79], [23, 24, 25, 26, 26.5, 27], [50.5, 52, 53.5, 55, 56.5, 58], 'from the shoulder')

/** "The Oxford Shirt" → "the Oxford Shirt", inside a sentence. */
function inSentence(name: string): string {
  return name.replace(/^The /, 'the ')
}

/**
 * Each colour's four generated photographs (scripts/shirtgen, design/STITCHFORD.md §4.5), front
 * first, then the technical drawing for every colour. The front is the main photograph, the back
 * the second view on cards, the collar and the cuff the close-ups. Each caption says what the frame
 * shows; the product page adds under the front that it is an illustration (STITCHFORD.md §2.7), for
 * as long as it is one.
 */
function photographs(slug: string, name: string, style: { collar: string; sleeve: 'full' | 'half' }, colours: readonly { name: string }[]): SeedImage[] {
  const shirt = inSentence(name)
  const images = colours.flatMap(({ name: colour }): SeedImage[] => {
    const file = (view: string) => `/images/products/${slug}/${slugify(colour)}-${view}.jpg`
    const tone = colour.toLowerCase()
    return [
      { src: file('front'), role: 'main', colour, alt: `${name} in ${tone}, laid flat, seen from the front`, caption: 'Front view.' },
      { src: file('back'), role: 'alternate', colour, alt: `${name} in ${tone}, laid flat, seen from the back`, caption: 'Back view.' },
      { src: file('collar'), role: 'detail', colour, alt: `The ${style.collar} of ${shirt} in ${tone}, close up`, caption: `The ${style.collar}, close up.` },
      style.sleeve === 'full'
        ? { src: file('cuff'), role: 'detail', colour, alt: `The cuff of ${shirt} in ${tone}, close up, with its single button`, caption: 'The single-button cuff, close up.' }
        : { src: file('cuff'), role: 'detail', colour, alt: `The half sleeve of ${shirt} in ${tone}, close up, with its turned-up hem`, caption: 'The turned-up sleeve hem, close up.' },
    ]
  })
  return [...images, technicalDrawing(slug, name)]
}

/** The technical drawing, for every colour. */
function technicalDrawing(slug: string, name: string): SeedImage {
  return {
    src: `/images/products/${slug}/flat.svg`,
    role: 'flat',
    alt: `Technical drawing of ${inSentence(name)} from the front, marked A for chest, B for length, C for sleeve and D for shoulder`,
    caption: 'A for chest, B for length, C for sleeve and D for shoulder.',
  }
}

/** The same for a T-shirt: front, back, the ribbed neckline and the sleeve hem close up, then its drawing. */
function tShirtPhotographs(slug: string, name: string, colours: readonly { name: string }[]): SeedImage[] {
  const tShirt = inSentence(name)
  const images = colours.flatMap(({ name: colour }): SeedImage[] => {
    const file = (view: string) => `/images/products/${slug}/${slugify(colour)}-${view}.jpg`
    const tone = colour.toLowerCase()
    return [
      { src: file('front'), role: 'main', colour, alt: `${name} in ${tone}, laid flat, seen from the front`, caption: 'Front view.' },
      { src: file('back'), role: 'alternate', colour, alt: `${name} in ${tone}, laid flat, seen from the back`, caption: 'Back view.' },
      { src: file('collar'), role: 'detail', colour, alt: `The ribbed crew neck of ${tShirt} in ${tone}, close up`, caption: 'The ribbed crew neck, close up.' },
      { src: file('cuff'), role: 'detail', colour, alt: `The short sleeve of ${tShirt} in ${tone}, close up, with its twin-needle hem`, caption: 'The twin-needle sleeve hem, close up.' },
    ]
  })
  return [...images, technicalDrawing(slug, name)]
}

export const FABRICS = [
  {
    slug: 'oxford-cotton',
    name: 'Oxford cotton',
    origin: 'Ahmedabad, Gujarat',
    weight: '140 g per square metre',
    usedFor: 'Oxford shirts',
    description:
      'A soft, breathable cotton with a lightly textured surface, made by weaving pairs of fine yarns across a heavier one. It is slightly heavier than poplin and becomes softer with every wash. Machine wash at 30\u00a0°C and dry in shade.',
    swatchImage: '/images/fabrics/oxford-cotton.jpg',
  },
  {
    slug: 'cotton-poplin',
    name: 'Cotton poplin',
    origin: 'Coimbatore, Tamil Nadu',
    weight: '110 g per square metre',
    usedFor: 'Cuban collar and formal shirts',
    description:
      'A smooth, lightweight cotton, closely woven from fine two-ply yarn. It feels cool against the skin, has a subtle sheen and irons to a crisp finish. Machine wash at 30\u00a0°C and iron while slightly damp.',
    swatchImage: '/images/fabrics/cotton-poplin.jpg',
  },
  {
    slug: 'cotton-linen',
    name: 'Cotton-linen',
    origin: 'Bhilwara, Rajasthan',
    weight: '150 g per square metre',
    usedFor: 'Linen shirts',
    description:
      'A breathable blend of 55% linen and 45% cotton that creases less than pure linen. It feels slightly crisp at first and softens with washing, and light creasing is a natural characteristic of the fabric. Machine wash at 30\u00a0°C and dry in shade to protect the colour.',
    swatchImage: '/images/fabrics/cotton-linen.jpg',
  },
  {
    slug: 'denim',
    name: 'Denim',
    origin: 'Ahmedabad, Gujarat',
    weight: '170 g per square metre',
    usedFor: 'Denim shirts',
    description:
      'A lightweight shirting denim in a twill weave, with indigo yarns on the outside and a paler reverse. The colour softens naturally with wear and washing, most noticeably at the collar, cuffs and seams. Machine wash inside out at 30\u00a0°C, separately for the first few washes.',
    swatchImage: '/images/fabrics/denim.jpg',
  },
  {
    slug: 'chambray',
    name: 'Chambray',
    origin: 'Erode, Tamil Nadu',
    weight: '120 g per square metre',
    usedFor: 'Chambray shirts',
    description:
      'A plain-woven cotton that combines coloured and white yarns for the look of denim in a lighter fabric. It is softer and cooler than denim, and the colour fades gently with washing. Machine wash at 30\u00a0°C with similar colours.',
    swatchImage: '/images/fabrics/chambray.jpg',
  },
  {
    // The T-shirts' fabric: off the shop with them until the owner shows the section (STITCHFORD.md §4.6).
    slug: 'cotton-jersey',
    name: 'Cotton jersey',
    origin: 'Tiruppur, Tamil Nadu',
    weight: '180 to 240 g per square metre',
    usedFor: 'T-shirts',
    description:
      'A soft, breathable cotton that is knitted rather than woven, so it stretches comfortably as you move. It feels smooth against the skin and becomes softer with washing. Machine wash inside out at 30\u00a0°C with similar colours, and dry in shade.',
    swatchImage: '/images/fabrics/cotton-jersey.jpg',
  },
] as const

/**
 * The shirt types and T-shirts (Catalogue, Categories), each a collection at /men/<slug>. T-shirts
 * is complete and hidden: showing it there puts its page, its products and its links on the shop at
 * once (STITCHFORD.md §4.6).
 */
export const CATEGORIES: { side: 'men'; slug: string; name: string; description: string; hidden?: boolean }[] = [
  { side: 'men', slug: 'oxford-shirts', name: 'Oxford shirts', description: 'Button-down shirts in soft Oxford cotton for work and weekends.' },
  { side: 'men', slug: 'linen-shirts', name: 'Linen shirts', description: 'Lightweight cotton-linen shirts for warm, humid days.' },
  { side: 'men', slug: 'cuban-collar-shirts', name: 'Cuban collar shirts', description: 'Relaxed half-sleeve shirts in cotton poplin, with an open collar and a straight hem.' },
  { side: 'men', slug: 'formal-shirts', name: 'Formal shirts', description: 'Crisp poplin shirts with a spread collar, for the office and special occasions.' },
  { side: 'men', slug: 'denim-shirts', name: 'Denim shirts', description: 'Casual shirts in lightweight denim and soft chambray.' },
  { side: 'men', slug: 't-shirts', name: 'T-shirts', description: 'Crew-neck T-shirts in soft, breathable cotton jersey, for every day.', hidden: true },
]

const OXFORD_COLOURS = [
  { name: 'White', hex: '#F7F7F4', stock: [6, 14, 16, 11, 7, 0] },
  { name: 'Sky', hex: '#BFD3E6', stock: [5, 12, 2, 9, 5, 3] },
  { name: 'Pink', hex: '#EBC9CB', stock: [4, 9, 10, 7, 3, 3] },
  { name: 'Sage', hex: '#B7C4AE', stock: [3, 8, 9, 6, 4, 3] },
]
const STRIPED_OXFORD_COLOURS = [
  { name: 'Blue stripe', hex: '#5B7FB2', stock: [4, 10, 11, 8, 4, 3] },
  { name: 'Green stripe', hex: '#4F7A5C', stock: [3, 7, 9, 6, 3, 3] },
]
const LINEN_COLOURS = [
  { name: 'White', hex: '#F5F3EE', stock: [5, 11, 12, 9, 5, 3] },
  { name: 'Sand', hex: '#D9CBB0', stock: [4, 10, 11, 8, 4, 3] },
  { name: 'Olive', hex: '#7D7B55', stock: [3, 8, 7, 1, 3, 3] },
  { name: 'Sky', hex: '#B9CCDD', stock: [4, 9, 10, 7, 3, 3] },
]
const BAND_COLLAR_COLOURS = [
  { name: 'Ecru', hex: '#E9E1CF', stock: [4, 9, 10, 7, 4, 3] },
  { name: 'Indigo', hex: '#3A4A6B', stock: [3, 8, 9, 6, 3, 3] },
]
const CUBAN_COLOURS = [
  { name: 'Black', hex: '#1E1E1F', stock: [6, 13, 14, 10, 6, 3] },
  { name: 'Ecru', hex: '#E8E0CE', stock: [5, 11, 12, 9, 5, 3] },
  { name: 'Rust', hex: '#A4532E', stock: [2, 9, 10, 7, 4, 3] },
  { name: 'Bottle green', hex: '#2F4A3A', stock: [4, 9, 10, 7, 3, 3] },
]
const STRIPED_CUBAN_COLOURS = [
  { name: 'Brown stripe', hex: '#7A5A3C', stock: [4, 9, 10, 7, 3, 3] },
  { name: 'Blue stripe', hex: '#2F5D8C', stock: [4, 10, 11, 8, 4, 3] },
]
const POPLIN_COLOURS = [
  { name: 'White', hex: '#FAFAF8', stock: [7, 15, 17, 12, 7, 4] },
  { name: 'Light blue', hex: '#CFE0EF', stock: [6, 13, 14, 10, 6, 3] },
  { name: 'Grey', hex: '#B9BDC2', stock: [4, 9, 10, 7, 4, 3] },
  { name: 'Lilac', hex: '#CFC6DE', stock: [3, 7, 8, 5, 3, 1] },
]
const PINSTRIPE_COLOURS = [
  { name: 'Navy pinstripe', hex: '#22304D', stock: [5, 11, 12, 9, 5, 3] },
  { name: 'Grey pinstripe', hex: '#6C7079', stock: [4, 9, 10, 7, 3, 3] },
]
const DENIM_COLOURS = [
  { name: 'Indigo', hex: '#2D3E5E', stock: [4, 10, 11, 8, 4, 3] },
  { name: 'Light wash', hex: '#7F9BBD', stock: [3, 8, 9, 6, 2, 3] },
]
const CHAMBRAY_COLOURS = [
  { name: 'Light blue', hex: '#A9BCD3', stock: [3, 7, 8, 6, 3, 3] },
  { name: 'Grey', hex: '#A7A9AC', stock: [3, 6, 7, 5, 3, 3] },
]
const CREW_NECK_COLOURS = [
  { name: 'White', hex: '#F7F7F4', stock: [8, 16, 18, 13, 8, 5] },
  { name: 'Black', hex: '#1E1E1F', stock: [8, 15, 17, 12, 7, 4] },
  { name: 'Navy', hex: '#27324A', stock: [6, 12, 14, 10, 6, 4] },
  { name: 'Sage', hex: '#B7C4AE', stock: [4, 9, 10, 7, 4, 3] },
]
const HEAVYWEIGHT_COLOURS = [
  { name: 'Ecru', hex: '#E9E1CF', stock: [4, 10, 11, 8, 4, 3] },
  { name: 'Charcoal', hex: '#3F4245', stock: [4, 9, 10, 8, 4, 3] },
  { name: 'Bottle green', hex: '#2F4A3A', stock: [3, 8, 9, 6, 3, 3] },
]
const STRIPED_T_SHIRT_COLOURS = [
  { name: 'Navy stripe', hex: '#27324A', stock: [4, 10, 11, 8, 4, 3] },
  { name: 'Green stripe', hex: '#4F7A5C', stock: [3, 8, 9, 6, 3, 3] },
]

/*
 * Stock is a believable spread with a few sizes nearly gone ("Only 2 left in L": the Oxford Shirt
 * in sky, the Linen Shirt in olive at XL, the Cuban Collar Shirt in rust at S, the Poplin Shirt in
 * lilac at 3XL, the Denim Shirt in light wash at XXL) and one size sold out, so Notify me shows:
 * the Oxford Shirt in white, 3XL.
 */
export const PRODUCTS: SeedProduct[] = [
  {
    slug: 'the-oxford-shirt',
    name: 'The Oxford Shirt',
    fabricLine: 'in Oxford cotton',
    side: 'men',
    category: 'oxford-shirts',
    fabric: 'oxford-cotton',
    priceRupees: 999,
    gstRule: APPAREL,
    hsn: HSN_COTTON,
    sizeSystem: 'shirt',
    sizes: SHIRT_SIZES,
    colours: OXFORD_COLOURS,
    summary: 'A classic button-down shirt in soft Oxford cotton, with a chest pocket and a curved hem.',
    details: {
      description: [
        'An everyday classic in breathable Oxford cotton that becomes softer with every wash. The button-down collar keeps its shape with or without a tie, and the curved hem can be worn tucked in or untucked. Pair it with chinos for work or jeans for the weekend.',
      ],
      features: ['Button-down collar', 'Patch pocket on the left chest', 'Single-button cuffs', 'Box pleat at the back', 'Curved hem'],
      composition: '100% cotton, 140 g per square metre',
      outer: '100% cotton Oxford, woven in Ahmedabad, Gujarat, 140 g per square metre',
      care: COTTON_CARE,
      careNote: COTTON_NOTE,
      countryOfOrigin: 'India',
      manufactureMonth: MADE,
      styleCode: 'OX-101',
      fit: REGULAR,
      guideNote: REGULAR_EASE,
      measurements: REGULAR_MEASUREMENTS,
    },
    label: 'Bestseller',
    images: photographs('the-oxford-shirt', 'The Oxford Shirt', { collar: 'button-down collar', sleeve: 'full' }, OXFORD_COLOURS),
  },
  {
    slug: 'the-striped-oxford',
    name: 'The Striped Oxford',
    fabricLine: 'in striped Oxford cotton',
    side: 'men',
    category: 'oxford-shirts',
    fabric: 'oxford-cotton',
    priceRupees: 1_049,
    gstRule: APPAREL,
    hsn: HSN_COTTON,
    sizeSystem: 'shirt',
    sizes: SHIRT_SIZES,
    colours: STRIPED_OXFORD_COLOURS,
    summary: 'A button-down shirt in finely striped Oxford cotton, with a clean, pocket-free front.',
    details: {
      description: [
        'Fine stripes are woven into soft Oxford cotton rather than printed, so they keep their colour wash after wash. The button-down collar and clean front sit neatly under a jacket. Team the shirt with tailored trousers at the office, or roll up the sleeves for a casual look.',
      ],
      features: ['Fine woven stripe', 'Button-down collar', 'Clean, pocket-free front', 'Curved hem'],
      composition: '100% cotton, 140 g per square metre',
      outer: '100% cotton Oxford, woven in Ahmedabad, Gujarat, 140 g per square metre',
      care: COTTON_CARE,
      careNote: COTTON_NOTE,
      countryOfOrigin: 'India',
      manufactureMonth: MADE,
      styleCode: 'OX-102',
      fit: REGULAR,
      guideNote: REGULAR_EASE,
      measurements: REGULAR_MEASUREMENTS,
    },
    images: photographs('the-striped-oxford', 'The Striped Oxford', { collar: 'button-down collar', sleeve: 'full' }, STRIPED_OXFORD_COLOURS),
  },
  {
    slug: 'the-linen-shirt',
    name: 'The Linen Shirt',
    fabricLine: 'in cotton-linen',
    side: 'men',
    category: 'linen-shirts',
    fabric: 'cotton-linen',
    priceRupees: 1_199,
    gstRule: APPAREL,
    hsn: HSN_OTHER,
    sizeSystem: 'shirt',
    sizes: SHIRT_SIZES,
    colours: LINEN_COLOURS,
    summary: 'A breathable cotton-linen shirt with a spread collar and a chest pocket, for warm, humid days.',
    details: {
      description: [
        'A breathable blend of linen and cotton stays cool in the heat and creases less than pure linen. The shirt has a classic spread collar, a chest pocket and cuffs that roll up neatly. Wear it buttoned up with cotton trousers, or open over a T-shirt.',
      ],
      features: ['Cotton-linen that softens with washing', 'Spread collar', 'Patch pocket on the left chest', 'Single-button cuffs that roll up neatly', 'Curved hem'],
      composition: '55% linen, 45% cotton, 150 g per square metre',
      outer: '55% linen and 45% cotton, woven in Bhilwara, Rajasthan, 150 g per square metre',
      care: LINEN_CARE,
      careNote: 'Hang the shirt to dry straight after washing, and most creases will fall out. For a crisper finish, iron it while damp.',
      countryOfOrigin: 'India',
      manufactureMonth: MADE_NEW,
      styleCode: 'LN-201',
      fit: REGULAR,
      guideNote: REGULAR_EASE,
      measurements: REGULAR_MEASUREMENTS,
    },
    label: 'New season',
    isNew: true,
    images: photographs('the-linen-shirt', 'The Linen Shirt', { collar: 'spread collar', sleeve: 'full' }, LINEN_COLOURS),
  },
  {
    slug: 'the-band-collar-linen',
    name: 'The Band-Collar Linen Shirt',
    fabricLine: 'in cotton-linen',
    side: 'men',
    category: 'linen-shirts',
    fabric: 'cotton-linen',
    priceRupees: 1_099,
    gstRule: APPAREL,
    hsn: HSN_OTHER,
    sizeSystem: 'shirt',
    sizes: SHIRT_SIZES,
    colours: BAND_COLLAR_COLOURS,
    summary: 'A lightweight cotton-linen shirt with a neat band collar, for a relaxed look in hot weather.',
    details: {
      description: [
        'A neat band collar gives this cotton-linen shirt an open neckline and a relaxed, understated style. The fabric is light and breathable in hot weather, and a plain front keeps the design simple. Wear it untucked, with chinos or linen trousers.',
      ],
      features: ['Neat band collar', 'Plain front without a pocket', 'Single-button cuffs', 'Curved hem'],
      composition: '55% linen, 45% cotton, 150 g per square metre',
      outer: '55% linen and 45% cotton, woven in Bhilwara, Rajasthan, 150 g per square metre',
      care: LINEN_CARE,
      careNote: 'Hang the shirt to dry straight after washing, and most creases will fall out. For a crisper finish, iron it while damp.',
      countryOfOrigin: 'India',
      manufactureMonth: MADE_NEW,
      styleCode: 'LN-202',
      fit: REGULAR,
      guideNote: REGULAR_EASE,
      measurements: REGULAR_MEASUREMENTS,
    },
    label: 'New season',
    isNew: true,
    images: photographs('the-band-collar-linen', 'The Band-Collar Linen Shirt', { collar: 'band collar', sleeve: 'full' }, BAND_COLLAR_COLOURS),
  },
  {
    slug: 'the-cuban-collar-shirt',
    name: 'The Cuban Collar Shirt',
    fabricLine: 'in cotton poplin',
    side: 'men',
    category: 'cuban-collar-shirts',
    fabric: 'cotton-poplin',
    priceRupees: 699,
    gstRule: APPAREL,
    hsn: HSN_COTTON,
    sizeSystem: 'shirt',
    sizes: SHIRT_SIZES,
    colours: CUBAN_COLOURS,
    summary: 'A relaxed half-sleeve shirt in smooth cotton poplin, with an open Cuban collar and a straight hem.',
    details: {
      description: [
        'Light, smooth cotton poplin makes this relaxed shirt comfortable on warm days. The Cuban collar lies open, without a top button, and the half sleeves finish in a neat turned-up hem. The straight hem is designed to be worn untucked, with shorts or jeans.',
      ],
      features: ['Open Cuban collar', 'Half sleeves with turned-up hems', 'Straight hem for untucked wear', 'Relaxed, boxy cut'],
      composition: '100% cotton, 110 g per square metre',
      outer: '100% cotton poplin, woven in Coimbatore, Tamil Nadu, 110 g per square metre',
      care: COTTON_CARE,
      careNote: COTTON_NOTE,
      countryOfOrigin: 'India',
      manufactureMonth: MADE,
      styleCode: 'CB-301',
      fit: RELAXED,
      guideNote: RELAXED_EASE,
      measurements: CUBAN_MEASUREMENTS,
    },
    label: 'Bestseller',
    images: photographs('the-cuban-collar-shirt', 'The Cuban Collar Shirt', { collar: 'Cuban collar', sleeve: 'half' }, CUBAN_COLOURS),
  },
  {
    slug: 'the-striped-cuban',
    name: 'The Striped Cuban Shirt',
    fabricLine: 'in striped cotton poplin',
    side: 'men',
    category: 'cuban-collar-shirts',
    fabric: 'cotton-poplin',
    priceRupees: 799,
    gstRule: APPAREL,
    hsn: HSN_COTTON,
    sizeSystem: 'shirt',
    sizes: SHIRT_SIZES,
    colours: STRIPED_CUBAN_COLOURS,
    summary: 'A half-sleeve Cuban collar shirt in cotton poplin, with a wide two-tone stripe and a chest pocket.',
    details: {
      description: [
        'A wide, two-tone stripe gives this lightweight poplin shirt a relaxed holiday look. It has an open collar, a chest pocket and turned-up half sleeves, in a roomy, boxy cut. Leave it untucked and pair it with plain shorts or trousers.',
      ],
      features: ['Wide two-tone stripe', 'Cuban collar with an open neck', 'Patch pocket on the left chest', 'Turned-up half sleeves', 'Straight hem'],
      composition: '100% cotton, 110 g per square metre',
      outer: '100% cotton poplin, woven in Coimbatore, Tamil Nadu, 110 g per square metre',
      care: COTTON_CARE,
      careNote: COTTON_NOTE,
      countryOfOrigin: 'India',
      manufactureMonth: MADE_NEW,
      styleCode: 'CB-302',
      fit: RELAXED,
      guideNote: RELAXED_EASE,
      measurements: CUBAN_MEASUREMENTS,
    },
    label: 'New season',
    isNew: true,
    images: photographs('the-striped-cuban', 'The Striped Cuban Shirt', { collar: 'Cuban collar', sleeve: 'half' }, STRIPED_CUBAN_COLOURS),
  },
  {
    slug: 'the-poplin-shirt',
    name: 'The Poplin Shirt',
    fabricLine: 'in cotton poplin',
    side: 'men',
    category: 'formal-shirts',
    fabric: 'cotton-poplin',
    priceRupees: 849,
    gstRule: APPAREL,
    hsn: HSN_COTTON,
    sizeSystem: 'shirt',
    sizes: SHIRT_SIZES,
    colours: POPLIN_COLOURS,
    summary: 'A crisp formal shirt in smooth cotton poplin, with a spread collar and single-button cuffs.',
    details: {
      description: [
        'Smooth cotton poplin with a subtle sheen irons to a crisp finish and stays cool through the working day. The spread collar can be worn with a tie or open at the neck, and the curved hem stays tucked in. The shirt works equally well with a suit for formal occasions and with smart trousers for the office.',
      ],
      features: ['Spread collar', 'Clean front without a pocket', 'Single-button cuffs', 'Curved hem that stays tucked in'],
      composition: '100% cotton, 110 g per square metre',
      outer: '100% cotton poplin, woven in Coimbatore, Tamil Nadu, 110 g per square metre',
      care: COTTON_CARE,
      careNote: COTTON_NOTE,
      countryOfOrigin: 'India',
      manufactureMonth: MADE,
      styleCode: 'FM-401',
      fit: REGULAR,
      guideNote: REGULAR_EASE,
      measurements: REGULAR_MEASUREMENTS,
    },
    images: photographs('the-poplin-shirt', 'The Poplin Shirt', { collar: 'spread collar', sleeve: 'full' }, POPLIN_COLOURS),
  },
  {
    slug: 'the-pinstripe-shirt',
    name: 'The Pinstripe Shirt',
    fabricLine: 'in pinstripe cotton poplin',
    side: 'men',
    category: 'formal-shirts',
    fabric: 'cotton-poplin',
    priceRupees: 899,
    gstRule: APPAREL,
    hsn: HSN_COTTON,
    sizeSystem: 'shirt',
    sizes: SHIRT_SIZES,
    colours: PINSTRIPE_COLOURS,
    summary: 'A formal office shirt in cotton poplin, with a fine woven pinstripe and a spread collar.',
    details: {
      description: [
        'A fine pinstripe, woven into smooth cotton poplin, gives this shirt a smart, professional look. The spread collar, single-button cuffs and pocket-free front keep the design clean and formal. Add a tie for business meetings, or leave the collar open in the evening.',
      ],
      features: ['Fine woven pinstripe', 'Spread collar', 'Pocket-free front', 'Curved hem that stays tucked in'],
      composition: '100% cotton, 110 g per square metre',
      outer: '100% cotton poplin, woven in Coimbatore, Tamil Nadu, 110 g per square metre',
      care: COTTON_CARE,
      careNote: COTTON_NOTE,
      countryOfOrigin: 'India',
      manufactureMonth: MADE,
      styleCode: 'FM-402',
      fit: REGULAR,
      guideNote: REGULAR_EASE,
      measurements: REGULAR_MEASUREMENTS,
    },
    images: photographs('the-pinstripe-shirt', 'The Pinstripe Shirt', { collar: 'spread collar', sleeve: 'full' }, PINSTRIPE_COLOURS),
  },
  {
    slug: 'the-denim-shirt',
    name: 'The Denim Shirt',
    fabricLine: 'in denim',
    side: 'men',
    category: 'denim-shirts',
    fabric: 'denim',
    priceRupees: 1_149,
    gstRule: APPAREL,
    hsn: HSN_COTTON,
    sizeSystem: 'shirt',
    sizes: SHIRT_SIZES,
    colours: DENIM_COLOURS,
    summary: 'A casual shirt in lightweight denim, with a button-down collar and two buttoned flap pockets.',
    details: {
      description: [
        'This casual shirt is made from lightweight cotton denim, and its colour softens naturally with wear and washing. The button-down collar and two chest pockets with buttoned flaps give it classic denim styling. Button it up with chinos, or layer it over a plain T-shirt at the weekend.',
      ],
      features: ['Two chest pockets with buttoned flaps', 'Button-down collar', 'Single-button cuffs', 'Curved hem'],
      composition: '100% cotton, 170 g per square metre',
      outer: '100% cotton denim, woven in Ahmedabad, Gujarat, 170 g per square metre',
      care: DENIM_CARE,
      careNote: 'Indigo dye may run at first, so wash the shirt separately for the first few washes. Washing it inside out helps to keep the colour even.',
      countryOfOrigin: 'India',
      manufactureMonth: MADE,
      styleCode: 'DN-501',
      fit: REGULAR,
      guideNote: REGULAR_EASE,
      measurements: REGULAR_MEASUREMENTS,
    },
    images: photographs('the-denim-shirt', 'The Denim Shirt', { collar: 'button-down collar', sleeve: 'full' }, DENIM_COLOURS),
  },
  {
    slug: 'the-chambray-shirt',
    name: 'The Chambray Shirt',
    fabricLine: 'in chambray',
    side: 'men',
    category: 'denim-shirts',
    fabric: 'chambray',
    priceRupees: 899,
    compareAtRupees: 1_049,
    gstRule: APPAREL,
    hsn: HSN_COTTON,
    sizeSystem: 'shirt',
    sizes: SHIRT_SIZES,
    colours: CHAMBRAY_COLOURS,
    summary: 'A soft, lightweight chambray shirt with the look of denim, a spread collar and a chest pocket.',
    details: {
      description: [
        'Chambray offers the look of denim in a lighter, cooler fabric for the warmer months. A spread collar, a chest pocket and a curved hem make this a versatile shirt that is easy to dress up or down. Try it with dark jeans, chinos or tailored shorts.',
      ],
      features: ['Soft, lightweight chambray', 'Spread collar', 'Patch pocket on the left chest', 'Single-button cuffs', 'Curved hem'],
      composition: '100% cotton, 120 g per square metre',
      outer: '100% cotton chambray, woven in Erode, Tamil Nadu, 120 g per square metre',
      care: COTTON_CARE,
      careNote: COTTON_NOTE,
      countryOfOrigin: 'India',
      manufactureMonth: MADE,
      styleCode: 'DN-502',
      fit: REGULAR,
      guideNote: REGULAR_EASE,
      measurements: REGULAR_MEASUREMENTS,
    },
    images: photographs('the-chambray-shirt', 'The Chambray Shirt', { collar: 'spread collar', sleeve: 'full' }, CHAMBRAY_COLOURS),
  },
  {
    slug: 'the-crew-neck-t-shirt',
    name: 'The Crew Neck T-Shirt',
    fabricLine: 'in cotton jersey',
    side: 'men',
    category: 't-shirts',
    fabric: 'cotton-jersey',
    priceRupees: 599,
    gstRule: APPAREL,
    hsn: HSN_T_SHIRT,
    sizeSystem: 't-shirt',
    sizes: SHIRT_SIZES,
    colours: CREW_NECK_COLOURS,
    summary: 'An everyday T-shirt in soft cotton jersey, with a ribbed crew neck and a regular fit.',
    details: {
      description: [
        'Soft, breathable cotton jersey makes this T-shirt comfortable from morning to evening. The ribbed crew neck keeps its shape, and the regular fit layers neatly under an open shirt. Wear it with jeans, chinos or shorts.',
      ],
      features: ['Ribbed crew neck', 'Taped neck seam for comfort', 'Short sleeves', 'Twin-needle hems'],
      composition: '100% cotton, 180 g per square metre',
      outer: '100% cotton jersey, knitted in Tiruppur, Tamil Nadu, 180 g per square metre',
      care: JERSEY_CARE,
      careNote: JERSEY_NOTE,
      countryOfOrigin: 'India',
      manufactureMonth: MADE_NEW,
      styleCode: 'TS-601',
      fit: REGULAR,
      guideNote: T_SHIRT_EASE,
      measurements: T_SHIRT_MEASUREMENTS,
    },
    label: 'New season',
    isNew: true,
    images: tShirtPhotographs('the-crew-neck-t-shirt', 'The Crew Neck T-Shirt', CREW_NECK_COLOURS),
  },
  {
    slug: 'the-heavyweight-t-shirt',
    name: 'The Heavyweight T-Shirt',
    fabricLine: 'in heavyweight cotton jersey',
    side: 'men',
    category: 't-shirts',
    fabric: 'cotton-jersey',
    priceRupees: 799,
    gstRule: APPAREL,
    hsn: HSN_T_SHIRT,
    sizeSystem: 't-shirt',
    sizes: SHIRT_SIZES,
    colours: HEAVYWEIGHT_COLOURS,
    summary: 'A relaxed T-shirt in substantial 240 g cotton jersey, with a wide ribbed neck and longer sleeves.',
    details: {
      description: [
        'Heavier cotton jersey gives this T-shirt a clean drape and a structured feel. Dropped shoulders and longer sleeves create a relaxed, contemporary shape. Wear it on its own in warm weather, or under a shirt when it is cooler.',
      ],
      features: ['Heavyweight 240 g cotton jersey', 'Wide ribbed crew neck', 'Dropped shoulders and longer sleeves', 'Taped neck seam for comfort', 'Relaxed fit'],
      composition: '100% cotton, 240 g per square metre',
      outer: '100% cotton jersey, knitted in Tiruppur, Tamil Nadu, 240 g per square metre',
      care: JERSEY_CARE,
      careNote: JERSEY_NOTE,
      countryOfOrigin: 'India',
      manufactureMonth: MADE_NEW,
      styleCode: 'TS-602',
      fit: T_SHIRT_RELAXED,
      guideNote: T_SHIRT_RELAXED_EASE,
      measurements: RELAXED_T_SHIRT_MEASUREMENTS,
    },
    label: 'New season',
    isNew: true,
    images: tShirtPhotographs('the-heavyweight-t-shirt', 'The Heavyweight T-Shirt', HEAVYWEIGHT_COLOURS),
  },
  {
    slug: 'the-striped-t-shirt',
    name: 'The Striped T-Shirt',
    fabricLine: 'in striped cotton jersey',
    side: 'men',
    category: 't-shirts',
    fabric: 'cotton-jersey',
    priceRupees: 699,
    gstRule: APPAREL,
    hsn: HSN_T_SHIRT,
    sizeSystem: 't-shirt',
    sizes: SHIRT_SIZES,
    colours: STRIPED_T_SHIRT_COLOURS,
    summary: 'A crew-neck T-shirt in soft cotton jersey, with even stripes across the body and sleeves.',
    details: {
      description: [
        'Even stripes are knitted into soft cotton jersey rather than printed, so they keep their colour wash after wash. The ribbed crew neck and regular fit make this an easy choice for the weekend. Pair it with plain trousers, denim or shorts.',
      ],
      features: ['Stripes knitted into the fabric', 'Ribbed crew neck', 'Short sleeves', 'Twin-needle hems'],
      composition: '100% cotton, 180 g per square metre',
      outer: '100% cotton jersey, knitted in Tiruppur, Tamil Nadu, 180 g per square metre',
      care: JERSEY_CARE,
      careNote: JERSEY_NOTE,
      countryOfOrigin: 'India',
      manufactureMonth: MADE_NEW,
      styleCode: 'TS-603',
      fit: REGULAR,
      guideNote: T_SHIRT_EASE,
      measurements: T_SHIRT_MEASUREMENTS,
    },
    label: 'New season',
    isNew: true,
    images: tShirtPhotographs('the-striped-t-shirt', 'The Striped T-Shirt', STRIPED_T_SHIRT_COLOURS),
  },
]
