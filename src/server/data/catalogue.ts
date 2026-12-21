/**
 * The starting catalogue (design/STITCHFORD.md §4): five shirt types, ten shirts in twenty-eight
 * colours, and the five cloths they are made of. Prices are in rupees here for readability and
 * converted to paise by the seed script. The products, stock and photographs are stand-ins
 * (DESIGN.md §16) until the owner's range is photographed; the owner changes them in the office.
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

/** The shirt sizes of the starting size chart (src/content/size-charts.ts), smallest first. */
export const SHIRT_SIZES = ['S', 'M', 'L', 'XL', 'XXL', '3XL']

const APPAREL: GstRule = { kind: 'apparel' }

/** HSN 6205 20 00, men's woven shirts of cotton; 6205 90 90, of other textiles (cotton-linen). */
const HSN_COTTON = '62052000'
const HSN_OTHER = '62059090'

/** Legal Metrology: goods made in India declare the month of manufacture. Stand-ins. */
const MADE = 'October 2026'
const MADE_NEW = 'November 2026'

/*
 * Where the shirts are cut and sewn is not stated: the brand package's sample (a Bengaluru workshop)
 * waits for the owner to confirm it before it reaches customer copy (DESIGN.md §16). Country of
 * origin (India) is the confirmed fact, on the neck label and under Product details.
 */

/** The care label of a cotton or cotton-linen shirt, in the order a care label reads. */
function shirtCare(wash = 'Machine wash at 30 °C', iron = 'Iron at medium heat'): CareInstruction[] {
  return [
    { symbol: 'machine-wash-30', label: wash },
    { symbol: 'do-not-bleach', label: 'Do not bleach' },
    { symbol: 'do-not-tumble', label: 'Do not tumble dry' },
    { symbol: 'line-dry-shade', label: 'Line dry in shade' },
    { symbol: 'iron-medium', label: iron },
    { symbol: 'do-not-dry-clean', label: 'Do not dry clean' },
  ]
}

const COTTON_CARE = shirtCare()
const LINEN_CARE = shirtCare('Machine wash at 30 °C', 'Iron at medium heat while damp')
const DENIM_CARE = shirtCare('Machine wash at 30 °C, inside out')

const COTTON_NOTE = 'Wash it with similar colours and hang it on a hanger to dry, out of direct sun; it then needs only a light iron.'

const REGULAR = 'Regular fit. Take your usual size.'
const RELAXED = 'Relaxed, boxy fit. Take your usual size, or one down for a closer fit.'
const REGULAR_EASE = 'The shirt is 5 to 9 cm bigger than the chest it fits, all the way round, so it sits easily without billowing.'
const RELAXED_EASE = 'The shirt is 9 to 13 cm bigger than the chest it fits, all the way round, for an easy, boxy shape.'

/**
 * A shirt's measurements in centimetres, laid flat, against the four points on its technical
 * drawing: A chest (armpit to armpit), B length (collar seam at the centre back to the hem),
 * C sleeve (shoulder seam to the end of the cuff, or to the hem of a half sleeve), D shoulder.
 */
function measurements(chest: number[], length: number[], sleeve: number[], shoulder: number[]): NonNullable<ProductDetails['measurements']> {
  const bySize = (values: number[]) => Object.fromEntries(SHIRT_SIZES.map((size, i) => [size, values[i]!]))
  return [
    { label: 'Chest, laid flat', point: 'A', bySize: bySize(chest) },
    { label: 'Length, centre back', point: 'B', bySize: bySize(length) },
    { label: 'Sleeve, from the shoulder seam', point: 'C', bySize: bySize(sleeve) },
    { label: 'Shoulder, seam to seam', point: 'D', bySize: bySize(shoulder) },
  ]
}

/** The shirt chart's garment (half its chest, laid flat), for the regular fits. */
const REGULAR_MEASUREMENTS = measurements([51, 53.5, 56, 58.5, 61, 63.5], [72, 74, 76, 78, 79, 80], [62, 63.5, 65, 65.5, 66, 66.5], [43, 44.5, 46, 47.5, 49, 50.5])
/** The boxy Cuban collar shirts: 4 cm more at the chest, a dropped shoulder, a shorter straight hem and half sleeves. */
const CUBAN_MEASUREMENTS = measurements([53, 55.5, 58, 60.5, 63, 65.5], [70, 71.5, 73, 74.5, 75.5, 76.5], [23, 23.5, 24, 24.5, 25, 25.5], [44.5, 46, 47.5, 49, 50.5, 52])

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
      { src: file('front'), role: 'main', colour, alt: `${name} in ${tone}, laid flat, seen from the front`, caption: 'From the front.' },
      { src: file('back'), role: 'alternate', colour, alt: `${name} in ${tone}, laid flat, seen from the back`, caption: 'From the back.' },
      { src: file('collar'), role: 'detail', colour, alt: `The ${style.collar} of ${shirt} in ${tone}, close up`, caption: `The ${style.collar}, close up.` },
      style.sleeve === 'full'
        ? { src: file('cuff'), role: 'detail', colour, alt: `The cuff of ${shirt} in ${tone}, close up, with its single button`, caption: 'The cuff and its single button, close up.' }
        : { src: file('cuff'), role: 'detail', colour, alt: `The turned-up hem of a half sleeve of ${shirt} in ${tone}, close up`, caption: 'The turned-up hem of a half sleeve, close up.' },
    ]
  })
  images.push({
    src: `/images/products/${slug}/flat.svg`,
    role: 'flat',
    alt: `Technical drawing of ${shirt} from the front, marked A for chest, B for length, C for sleeve and D for shoulder`,
    caption: 'A for chest, B for length, C for sleeve and D for shoulder.',
  })
  return images
}

export const FABRICS = [
  {
    slug: 'oxford-cotton',
    name: 'Oxford cotton',
    origin: 'Ahmedabad, Gujarat',
    weight: '140 g per square metre',
    usedFor: 'Oxford shirts',
    description:
      'Pairs of fine yarns woven across a heavier one, which gives the cloth its soft, slightly textured face. It is thick enough to wear without a vest, softens with every wash and looks better for a few years of wear. Wash at 30 °C and dry in shade.',
    swatchImage: '/images/fabrics/oxford-cotton.jpg',
  },
  {
    slug: 'cotton-poplin',
    name: 'Cotton poplin',
    origin: 'Coimbatore, Tamil Nadu',
    weight: '110 g per square metre',
    usedFor: 'Cuban collar and formal shirts',
    description:
      'A close plain weave of fine two-ply cotton, smooth and cool against the skin, with a quiet sheen. It irons crisp for the office and stays light in the heat. Wash at 30 °C and iron while slightly damp.',
    swatchImage: '/images/fabrics/cotton-poplin.jpg',
  },
  {
    slug: 'cotton-linen',
    name: 'Cotton-linen',
    origin: 'Bhilwara, Rajasthan',
    weight: '150 g per square metre',
    usedFor: 'Linen shirts',
    description:
      'Linen woven with cotton, 55 to 45, so it breathes like linen and creases a little less. It starts slightly crisp and softens with every wash; the creases it keeps are part of its look. Wash at 30 °C and dry in shade to keep the colour.',
    swatchImage: '/images/fabrics/cotton-linen.jpg',
  },
  {
    slug: 'denim',
    name: 'Denim',
    origin: 'Ahmedabad, Gujarat',
    weight: '170 g per square metre',
    usedFor: 'Denim shirts',
    description:
      'A light shirting denim: an indigo warp across a white weft in a twill, so the inside is paler than the face. It fades where it is worn, at the collar, the cuffs and the seams, and each shirt fades its own way. Wash inside out at 30 °C, on its own at first.',
    swatchImage: '/images/fabrics/denim.jpg',
  },
  {
    slug: 'chambray',
    name: 'Chambray',
    origin: 'Erode, Tamil Nadu',
    weight: '120 g per square metre',
    usedFor: 'Chambray shirts',
    description:
      'Plain-woven with a coloured warp and a white weft, chambray looks like denim and wears like a light cotton shirt. It is softer and cooler than denim, and fades gently with washing. Wash at 30 °C with similar colours.',
    swatchImage: '/images/fabrics/chambray.jpg',
  },
] as const

/** The shirt types (Catalogue, Categories), each a collection at /men/<slug>. */
export const CATEGORIES = [
  { side: 'men', slug: 'oxford-shirts', name: 'Oxford shirts', description: 'Button-down shirts in soft Oxford cotton, for every day.' },
  { side: 'men', slug: 'linen-shirts', name: 'Linen shirts', description: 'Cotton-linen shirts that stay cool in the heat.' },
  { side: 'men', slug: 'cuban-collar-shirts', name: 'Cuban collar shirts', description: 'Half-sleeved shirts with an open collar, cut to wear untucked.' },
  { side: 'men', slug: 'formal-shirts', name: 'Formal shirts', description: 'Poplin shirts with a spread collar, for work and for occasions.' },
  { side: 'men', slug: 'denim-shirts', name: 'Denim shirts', description: 'Denim and chambray shirts that fade with wear.' },
] as const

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
    summary: 'An everyday button-down in soft Oxford cotton, with a chest pocket and a curved hem that sits well tucked in or left out.',
    details: {
      description: [
        'Our everyday shirt: a button-down collar that keeps its roll without a tie, a pocket on the chest and a curved hem that works tucked in or left out. The Oxford cotton is thick enough to wear without a vest and softens with every wash.',
      ],
      features: ['Button-down collar', 'Patch pocket on the left chest', 'Single-button cuffs and a box pleat at the back', 'Curved hem'],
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
    summary: 'The Oxford shirt in a fine stripe, with a button-down collar and a clean front without a pocket.',
    details: {
      description: [
        'A fine stripe woven into the Oxford cloth rather than printed on it, so it keeps its colour wash after wash. The front is plain, without a pocket, for a neat line under a jacket.',
      ],
      features: ['Button-down collar', 'Stripes woven into the cloth', 'Plain front without a pocket', 'Curved hem'],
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
    summary: 'A cool cotton-linen shirt with a spread collar and a chest pocket, for hot days and humid evenings.',
    details: {
      description: [
        'Linen woven with cotton, so it breathes like linen and creases a little less. A spread collar, a pocket on the chest and a curved hem: wear it buttoned up, or open over a T-shirt. It softens with every wash.',
      ],
      features: ['Spread collar', 'Patch pocket on the left chest', 'Single-button cuffs that roll up neatly', 'Curved hem'],
      composition: '55% linen, 45% cotton, 150 g per square metre',
      outer: '55% linen and 45% cotton, woven in Bhilwara, Rajasthan, 150 g per square metre',
      care: LINEN_CARE,
      careNote: 'Linen creases: hang it up as soon as it is washed and most creases fall out as it dries. Iron it while damp for a crisper look.',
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
    summary: 'A cotton-linen shirt with a neat band in place of a collar, cool enough for the warmest days.',
    details: {
      description: [
        'A short band where the collar would be, so the neck stays open and cool. In cotton-linen that breathes like linen and softens with every wash; wear it untucked with chinos or linen trousers.',
      ],
      features: ['Band collar', 'Plain front without a pocket', 'Single-button cuffs', 'Curved hem'],
      composition: '55% linen, 45% cotton, 150 g per square metre',
      outer: '55% linen and 45% cotton, woven in Bhilwara, Rajasthan, 150 g per square metre',
      care: LINEN_CARE,
      careNote: 'Linen creases: hang it up as soon as it is washed and most creases fall out as it dries. Iron it while damp for a crisper look.',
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
    summary: 'A relaxed half-sleeved shirt with an open Cuban collar and a straight hem, made to be worn untucked.',
    details: {
      description: [
        'A collar that lies open without a top button, half sleeves with a turned-up hem, and a straight hem cut to be worn untucked. The cotton poplin is light and smooth, for long, warm days.',
      ],
      features: ['Cuban collar that lies open', 'Half sleeves, turned up at the hem', 'Straight hem to wear untucked', 'Relaxed, boxy cut'],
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
    summary: 'The Cuban collar shirt in a wide stripe, with a chest pocket, half sleeves and a straight hem.',
    details: {
      description: [
        'A wide stripe in two tones, an open Cuban collar and a pocket on the chest. Half sleeves and a straight hem make it a shirt for weekends and holidays, worn untucked.',
      ],
      features: ['Cuban collar that lies open', 'Patch pocket on the left chest', 'Half sleeves, turned up at the hem', 'Straight hem to wear untucked'],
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
    summary: 'A crisp poplin shirt with a spread collar and single-button cuffs, for the office and for occasions.',
    details: {
      description: [
        'Smooth two-ply poplin with a quiet sheen, a spread collar that sits well with or without a tie, and a plain front. It irons crisp and stays cool through a long working day.',
      ],
      features: ['Spread collar', 'Plain front without a pocket', 'Single-button cuffs', 'Curved hem that stays tucked in'],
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
    summary: 'A fine pinstripe on smooth poplin, with a spread collar, for the office and the evening after.',
    details: {
      description: [
        'A fine pinstripe woven into smooth two-ply poplin, with a spread collar and single-button cuffs. Wear it with a tie to the office, and open at the neck afterwards.',
      ],
      features: ['Spread collar', 'Fine woven pinstripe', 'Plain front without a pocket', 'Curved hem that stays tucked in'],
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
    summary: 'A light denim shirt with a button-down collar and two flap pockets, that fades its own way with wear.',
    details: {
      description: [
        'Light shirting denim, an indigo warp across a white weft, with two flap pockets and a button-down collar. It fades where you wear it, at the collar, the cuffs and the seams, so no two look alike after a year.',
      ],
      features: ['Button-down collar', 'Two chest pockets with buttoned flaps', 'Single-button cuffs', 'Curved hem'],
      composition: '100% cotton, 170 g per square metre',
      outer: '100% cotton denim, woven in Ahmedabad, Gujarat, 170 g per square metre',
      care: DENIM_CARE,
      careNote: 'Indigo runs at first: wash it on its own for the first few washes, and inside out to keep the colour even.',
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
    summary: 'A soft chambray shirt with a spread collar and a chest pocket: the look of denim at the weight of a summer shirt.',
    details: {
      description: [
        'Chambray is plain-woven with a coloured warp and a white weft, so it looks like denim and wears like a light cotton shirt. A spread collar, a pocket on the chest and a curved hem, for every day from March to October.',
      ],
      features: ['Spread collar', 'Patch pocket on the left chest', 'Single-button cuffs', 'Curved hem'],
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
]
