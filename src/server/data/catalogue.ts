/**
 * The stand-in catalogue from the design canvas (design/DESIGN.md §16). Prices are in rupees
 * here for readability and converted to paise by the seed script. Replace with the client's
 * range before launch.
 */

import type { CareInstruction, ProductDetails } from '../db/schema'
import type { GstRule } from '@/lib/gst'
import type { SizeSystem } from '@/lib/sizes'

export interface SeedImage {
  src: string
  alt: string
  role: 'main' | 'alternate' | 'gallery' | 'detail' | 'flat'
  caption?: string
}

export interface SeedProduct {
  slug: string
  name: string
  fabricLine: string
  side: 'women' | 'men' | 'unisex'
  category: string
  fabric?: string
  priceRupees: number
  compareAtRupees?: number
  gstRule: GstRule
  hsn: string
  sizeSystem: SizeSystem
  sizes: string[]
  colours: { name: string; hex: string; stock: number[] }[]
  summary: string
  details: ProductDetails
  label?: 'New season' | 'Hand-finished'
  isNew?: boolean
  rating?: number
  reviewCount?: number
  images: SeedImage[]
}

const DRY_CLEAN: CareInstruction[] = [
  { symbol: 'dry-clean', label: 'Dry clean only' },
  { symbol: 'do-not-wash', label: 'Do not wash' },
  { symbol: 'do-not-bleach', label: 'Do not bleach' },
  { symbol: 'iron-low', label: 'Iron on low heat with a pressing cloth' },
  { symbol: 'do-not-tumble', label: 'Do not tumble dry' },
]

const HAND_WASH: CareInstruction[] = [
  { symbol: 'hand-wash', label: 'Hand wash cold' },
  { symbol: 'do-not-bleach', label: 'Do not bleach' },
  { symbol: 'do-not-tumble', label: 'Dry flat' },
  { symbol: 'iron-low', label: 'Iron on low heat' },
]

const WOMEN_SIZES = ['XS', 'S', 'M', 'L', 'XL']
const MEN_KNIT_SIZES = ['S', 'M', 'L', 'XL']
const MEN_COAT_SIZES = ['36', '38', '40', '42', '44', '46']
const APPAREL: GstRule = { kind: 'apparel' }

const coatMeasurements = (chest: number[], length: number[], sleeve: number[], shoulder: number[], sizes = WOMEN_SIZES) => [
  { label: 'Chest, measured flat', point: 'A', bySize: Object.fromEntries(sizes.map((s, i) => [s, chest[i]!])) },
  { label: 'Length from the shoulder', point: 'B', bySize: Object.fromEntries(sizes.map((s, i) => [s, length[i]!])) },
  { label: 'Sleeve from the shoulder seam', point: 'C', bySize: Object.fromEntries(sizes.map((s, i) => [s, sleeve[i]!])) },
  { label: 'Shoulder width', point: 'D', bySize: Object.fromEntries(sizes.map((s, i) => [s, shoulder[i]!])) },
]

export const FABRICS = [
  {
    slug: 'double-faced-wool',
    name: 'Double-faced wool',
    origin: 'Biella, Italy',
    weight: '620 g per metre',
    usedFor: 'Coats',
    description:
      'Two layers of wool woven together and then separated at the edges, so the coat needs no lining at the front and can be worn open. Brushed on both faces.',
    swatchImage: '/images/fabrics/double-faced-wool.jpg',
  },
  {
    slug: 'loden',
    name: 'Loden',
    origin: 'Tyrol, Austria',
    weight: '540 g per metre',
    usedFor: 'Coats',
    description:
      'Wool that is fulled and brushed until it sheds light rain and wind. It keeps its shape for decades and softens with wear.',
    swatchImage: '/images/fabrics/loden.jpg',
  },
  {
    slug: 'lambswool',
    name: 'Lambswool',
    origin: 'Hawick, Scotland',
    weight: 'Two-ply yarn',
    usedFor: 'Knitwear',
    description: 'The first shearing of the lamb, spun in the Scottish Borders. Warm without weight, and soft from the first wear.',
    swatchImage: '/images/fabrics/lambswool.jpg',
  },
  {
    slug: 'irish-linen',
    name: 'Irish linen',
    origin: 'Northern Ireland',
    weight: '190 g per metre',
    usedFor: 'Shirts and dresses',
    description: 'A close, dense linen woven in Northern Ireland. It creases less than most linen and softens with every wash.',
    swatchImage: '/images/fabrics/irish-linen.jpg',
  },
  {
    slug: 'washed-silk',
    name: 'Washed silk',
    origin: 'Como, Italy',
    weight: '95 g per metre',
    usedFor: 'Slips and blouses',
    description: 'Silk crepe de chine washed after dyeing for a matte, sand-soft surface that drapes on the bias.',
    swatchImage: '/images/fabrics/washed-silk.jpg',
  },
] as const

export const CATEGORIES = [
  { side: 'women', slug: 'coats-jackets', name: 'Coats & jackets', description: 'Wool, loden and cotton coats, cut and sewn in Portugal and finished by hand.' },
  { side: 'women', slug: 'knitwear', name: 'Knitwear', description: 'Merino, lambswool and cashmere knits.' },
  { side: 'women', slug: 'shirts-blouses', name: 'Shirts & blouses', description: 'Poplin, linen and silk.' },
  { side: 'women', slug: 'dresses', name: 'Dresses', description: 'Slips and dresses in silk and linen.' },
  { side: 'women', slug: 'trousers-skirts', name: 'Trousers & skirts', description: 'Tailored trousers and skirts.' },
  { side: 'women', slug: 'accessories', name: 'Accessories', description: 'Gloves, bags and small leather goods.' },
  { side: 'men', slug: 'coats-jackets', name: 'Coats & jackets', description: 'Loden and wool coats for winter and for travel.' },
  { side: 'men', slug: 'tailoring', name: 'Tailoring', description: 'Jackets and trousers.' },
  { side: 'men', slug: 'knitwear', name: 'Knitwear', description: 'Lambswool and merino knits.' },
  { side: 'men', slug: 'shirts', name: 'Shirts', description: 'Cotton and linen shirts.' },
  { side: 'men', slug: 'trousers', name: 'Trousers', description: 'Wool and cotton trousers.' },
  { side: 'men', slug: 'accessories', name: 'Accessories', description: 'Gloves, bags and small leather goods.' },
  { side: 'unisex', slug: 'accessories', name: 'Accessories', description: 'Gloves, bags and small leather goods.' },
] as const

export const PRODUCTS: SeedProduct[] = [
  {
    slug: 'the-ink-coat',
    name: 'The Ink Coat',
    fabricLine: 'in double-faced wool',
    side: 'women',
    category: 'coats-jackets',
    fabric: 'double-faced-wool',
    priceRupees: 68_500,
    gstRule: APPAREL,
    hsn: '6202',
    sizeSystem: 'women-letter',
    sizes: WOMEN_SIZES,
    colours: [
      { name: 'Ink', hex: '#22273A', stock: [4, 6, 2, 0, 3] },
      { name: 'Loden', hex: '#5B5E45', stock: [2, 3, 3, 1, 0] },
      { name: 'Tobacco', hex: '#9A7A55', stock: [1, 2, 2, 2, 1] },
    ],
    summary:
      'A long, single-breasted coat in double-faced wool, with no lining at the front so it falls straight and can be worn open.',
    details: {
      description: [
        'A long, single-breasted coat in double-faced wool from Biella. The two faces are separated by hand at every edge and turned in, so the coat has no lining at the front and falls straight when worn open.',
        'Set-in sleeves, a high notch lapel and deep side-seam pockets. Horn buttons are sewn on a thread shank so they sit on top of the thick cloth.',
      ],
      making: [
        'Edges separated and hand-felled',
        'Bound inside seams',
        'Shanked horn buttons',
      ],
      composition: 'Outer: 100% virgin wool, double-faced. Sleeve lining: 100% cupro.',
      lining: '100% cupro',
      care: DRY_CLEAN,
      countryOfOrigin: 'Portugal',
      styleCode: '0412-09',
      fit: 'Relaxed through the body, with room for a jumper underneath. Most customers take their usual size.',
      model: { heightCm: 177, size: 'S' },
      measurements: coatMeasurements([54, 56, 58, 60, 62], [116, 118, 120, 122, 124], [60, 61, 62, 63, 64], [40, 41, 42, 43, 44]),
    },
    label: 'New season',
    isNew: true,
    rating: 48,
    reviewCount: 32,
    images: [
      { src: '/images/products/ink-coat/1-full-length.jpg', role: 'main', alt: 'A woman in a long ink-black wool coat over a black roll-neck, standing full length among dried hogweed stems, holding an ice-cream cone', caption: 'Full length.' },
      { src: '/images/products/ink-coat/2-front.jpg', role: 'gallery', alt: 'The Ink Coat from the front, waist up, buttoned over a black roll-neck', caption: 'From the front.' },
      { src: '/images/products/ink-coat/3-back.jpg', role: 'gallery', alt: 'The Ink Coat from behind, looking back over the shoulder', caption: 'From the back.' },
      { src: '/images/products/ink-coat/4-fabric.jpg', role: 'detail', alt: 'Close-up of black wool twill, showing the diagonal weave', caption: 'The fabric, up close.' },
      { src: '/images/products/ink-coat/6-fog-full-length.jpg', role: 'alternate', alt: 'The Ink Coat worn full length in fog, among dried stems', caption: 'In the fog.' },
      { src: '/images/products/ink-coat/flat.svg', role: 'flat', alt: 'Technical drawing of the coat, front view, with measurement points A to D', caption: 'Measurement points A to D.' },
    ],
  },
  {
    slug: 'the-field-trench',
    name: 'The Field Trench',
    fabricLine: 'in waxed cotton',
    side: 'women',
    category: 'coats-jackets',
    priceRupees: 42_500,
    gstRule: APPAREL,
    hsn: '6202',
    sizeSystem: 'women-letter',
    sizes: WOMEN_SIZES,
    colours: [
      { name: 'Loden', hex: '#5B5E45', stock: [3, 5, 4, 3, 2] },
      { name: 'Sand', hex: '#B9A27E', stock: [2, 4, 3, 2, 1] },
    ],
    summary: 'A belted field trench in waxed cotton that sheds rain, with storm flaps and deep bellows pockets.',
    details: {
      description: [
        'A belted trench in a fine waxed cotton that sheds monsoon rain and softens to a matte finish with wear.',
        'Storm flap, bellows pockets and a back yoke. The belt can be tied or worn through the loops at the back.',
      ],
      composition: '100% cotton with a paraffin wax finish. Lining: 100% cotton.',
      lining: '100% cotton',
      care: [
        { symbol: 'do-not-wash', label: 'Do not wash; sponge clean' },
        { symbol: 'do-not-bleach', label: 'Do not bleach' },
        { symbol: 'do-not-tumble', label: 'Do not tumble dry' },
        { symbol: 'iron-low', label: 'Do not iron the waxed side' },
      ],
      countryOfOrigin: 'Portugal',
      styleCode: '0388-21',
      fit: 'Straight through the body. Take your usual size.',
      model: { heightCm: 172, size: 'S' },
      measurements: coatMeasurements([53, 55, 57, 59, 61], [104, 106, 108, 110, 112], [59, 60, 61, 62, 63], [39, 40, 41, 42, 43]),
    },
    label: 'New season',
    isNew: true,
    rating: 47,
    reviewCount: 18,
    images: [
      { src: '/images/products/field-trench/1-full-length.jpg', role: 'main', alt: 'A woman in an olive waxed-cotton trench coat, seen full length from the side among daffodils and budding branches' },
      { src: '/images/products/field-trench/2-front.jpg', role: 'alternate', alt: 'The Field Trench from the front, belted at the waist' },
    ],
  },
  {
    slug: 'the-check-overcoat',
    name: 'The Check Overcoat',
    fabricLine: 'in Shetland check',
    side: 'women',
    category: 'coats-jackets',
    priceRupees: 54_000,
    gstRule: APPAREL,
    hsn: '6202',
    sizeSystem: 'women-letter',
    sizes: WOMEN_SIZES,
    colours: [{ name: 'Brown check', hex: '#7A6650', stock: [2, 4, 3, 0, 1] }],
    summary: 'A double-breasted overcoat in a small Shetland wool check, with wide lapels and a half belt at the back.',
    details: {
      description: [
        'A double-breasted overcoat in a small brown and cream check woven from Shetland wool.',
        'Wide peak lapels, a half belt at the back and flapped pockets. Worn open over a dress or closed to the collar.',
      ],
      composition: 'Outer: 100% Shetland wool. Lining: 100% cupro.',
      lining: '100% cupro',
      care: DRY_CLEAN,
      countryOfOrigin: 'Portugal',
      styleCode: '0391-14',
      fit: 'Generous through the body. Size down for a closer fit.',
      model: { heightCm: 172, size: 'S' },
      measurements: coatMeasurements([56, 58, 60, 62, 64], [112, 114, 116, 118, 120], [60, 61, 62, 63, 64], [41, 42, 43, 44, 45]),
    },
    rating: 49,
    reviewCount: 11,
    images: [
      { src: '/images/products/check-overcoat/1-full-length.jpg', role: 'main', alt: 'A woman in a long brown and cream check overcoat worn open over a sage slip dress, seen full length among daffodils and budding branches' },
      { src: '/images/products/check-overcoat/2-front.jpg', role: 'alternate', alt: 'The Check Overcoat from the front, waist up, showing the wide lapels' },
    ],
  },
  {
    slug: 'the-bias-slip',
    name: 'The Bias Slip',
    fabricLine: 'in washed silk',
    side: 'women',
    category: 'dresses',
    fabric: 'washed-silk',
    priceRupees: 19_800,
    gstRule: APPAREL,
    hsn: '6204',
    sizeSystem: 'women-letter',
    sizes: WOMEN_SIZES,
    colours: [
      { name: 'Sage', hex: '#AEB59C', stock: [3, 5, 4, 3, 2] },
      { name: 'Bone', hex: '#E3DACB', stock: [2, 3, 3, 2, 1] },
      { name: 'Ink', hex: '#22273A', stock: [2, 2, 3, 2, 2] },
    ],
    summary: 'A slip dress cut on the bias in washed silk, with fine straps and covered buttons down the front.',
    details: {
      description: [
        'A slip cut on the bias in washed silk, so it follows the body without clinging. Fine adjustable straps and covered buttons down the front.',
        'Worn alone in the heat or under a coat in winter.',
      ],
      making: ['Cut on the bias', 'French seams', 'Hand-rolled hem'],
      composition: '100% silk crepe de chine, washed.',
      care: HAND_WASH,
      countryOfOrigin: 'Portugal',
      styleCode: '0277-33',
      fit: 'Close at the bust, falling straight from the waist. Take your usual size.',
      model: { heightCm: 172, size: 'S' },
    },
    label: 'Hand-finished',
    rating: 46,
    reviewCount: 24,
    images: [
      { src: '/images/products/bias-slip/1-main.jpg', role: 'main', alt: 'A woman in a sage silk slip dress with a beige trench coat slipping from her shoulders' },
      { src: '/images/products/bias-slip/2-portrait.jpg', role: 'alternate', alt: 'The Bias Slip in sage, waist up, showing the covered buttons' },
      { src: '/images/products/bias-slip/3-back.jpg', role: 'gallery', alt: 'The Bias Slip from behind, showing the crossed straps' },
    ],
  },
  {
    slug: 'the-ecru-trench',
    name: 'The Ecru Trench',
    fabricLine: 'in undyed cotton',
    side: 'women',
    category: 'coats-jackets',
    priceRupees: 44_000,
    gstRule: APPAREL,
    hsn: '6202',
    sizeSystem: 'women-letter',
    sizes: WOMEN_SIZES,
    colours: [{ name: 'Ecru', hex: '#E3DACB', stock: [2, 4, 4, 3, 2] }],
    summary: 'A long trench in undyed cotton gabardine, with a loose belt, ring-buckle cuffs and a storm flap.',
    details: {
      description: [
        'A long trench in undyed cotton gabardine, woven tightly enough to keep off a light shower.',
        'Ring-buckle cuff straps, a storm flap and a loose belt. Lighter than a wool coat, for milder cities and travel.',
      ],
      composition: '100% cotton gabardine, undyed. Lining: 100% cotton.',
      lining: '100% cotton',
      care: DRY_CLEAN,
      countryOfOrigin: 'Portugal',
      styleCode: '0386-02',
      fit: 'Relaxed. Take your usual size.',
      model: { heightCm: 172, size: 'S' },
      measurements: coatMeasurements([54, 56, 58, 60, 62], [118, 120, 122, 124, 126], [60, 61, 62, 63, 64], [40, 41, 42, 43, 44]),
    },
    rating: 47,
    reviewCount: 9,
    images: [
      { src: '/images/products/ecru-trench/1-full-length.jpg', role: 'main', alt: 'A woman in a long ecru cotton trench coat over a sage slip dress, seen full length among daffodils and budding branches' },
      { src: '/images/products/ecru-trench/2-front.jpg', role: 'alternate', alt: 'The Ecru Trench from the front, held open, with a bunch of daffodils' },
    ],
  },
  {
    slug: 'the-swing-trench',
    name: 'The Swing Trench',
    fabricLine: 'in cotton twill',
    side: 'women',
    category: 'coats-jackets',
    priceRupees: 47_500,
    gstRule: APPAREL,
    hsn: '6202',
    sizeSystem: 'women-letter',
    sizes: WOMEN_SIZES,
    colours: [{ name: 'Stone', hex: '#CFC6B5', stock: [2, 1, 3, 2, 1] }],
    summary: 'A swing-back trench in cotton twill that flares from the yoke, with a deep inverted pleat.',
    details: {
      description: [
        'A trench cut with a swing back that flares from a deep inverted pleat below the yoke.',
        'Raglan sleeves and a wide collar that can be worn up.',
      ],
      composition: '100% cotton twill. Lining: 100% cupro.',
      lining: '100% cupro',
      care: DRY_CLEAN,
      countryOfOrigin: 'Portugal',
      styleCode: '0394-07',
      fit: 'Full through the back. Take your usual size.',
      measurements: coatMeasurements([55, 57, 59, 61, 63], [108, 110, 112, 114, 116], [59, 60, 61, 62, 63], [39, 40, 41, 42, 43]),
    },
    rating: 45,
    reviewCount: 6,
    images: [
      { src: '/images/products/swing-trench/1-back.jpg', role: 'main', alt: 'A woman in a stone cotton trench coat, seen full length from behind against a white studio wall' },
    ],
  },
  {
    slug: 'the-roll-neck',
    name: 'The Roll-neck',
    fabricLine: 'in fine merino',
    side: 'women',
    category: 'knitwear',
    priceRupees: 22_500,
    gstRule: APPAREL,
    hsn: '6110',
    sizeSystem: 'women-letter',
    sizes: WOMEN_SIZES,
    colours: [{ name: 'Ink', hex: '#22273A', stock: [3, 6, 5, 4, 2] }],
    summary: 'A close roll-neck knitted from extra-fine merino, fine enough to wear under a coat.',
    details: {
      description: ['A close-fitting roll-neck in extra-fine merino, knitted on a fine gauge so it sits flat under a coat.'],
      composition: '100% extra-fine merino wool.',
      care: HAND_WASH,
      countryOfOrigin: 'Italy',
      styleCode: '0612-09',
      fit: 'Close-fitting. Size up for a looser fit.',
    },
    rating: 48,
    reviewCount: 41,
    images: [
      { src: '/images/products/roll-neck/1-detail.jpg', role: 'main', alt: 'Close view of a black fine-merino roll-neck worn under a black wool coat, a hand holding an ice-cream cone' },
    ],
  },
  {
    slug: 'the-driving-gloves',
    name: 'The Driving Gloves',
    fabricLine: 'in chestnut calf leather',
    side: 'unisex',
    category: 'accessories',
    priceRupees: 8_900,
    // Leather gloves are not HSN 61/62 apparel. Confirm the rate for HSN 4203 with the accountant.
    gstRule: { kind: 'fixed', ratePercent: 18 },
    hsn: '4203',
    sizeSystem: 'glove',
    sizes: ['7', '7.5', '8', '8.5', '9'],
    colours: [{ name: 'Chestnut', hex: '#8A3B2A', stock: [3, 5, 6, 4, 2] }],
    summary: 'Unlined driving gloves in soft calf leather, with a ribbed knit cuff and a press-stud tab.',
    details: {
      description: ['Unlined gloves in soft calf leather, stitched on the outside so the seams sit flat against the hand. A ribbed knit cuff and a press-stud tab at the wrist.'],
      composition: '100% calf leather. Cuff: 100% wool.',
      care: [{ symbol: 'do-not-wash', label: 'Do not wash; wipe with a soft dry cloth' }],
      countryOfOrigin: 'Italy',
      styleCode: '0901-31',
      fit: 'Measure around the knuckles, excluding the thumb.',
    },
    rating: 49,
    reviewCount: 57,
    images: [
      { src: '/images/products/driving-gloves/1-still-life.jpg', role: 'main', alt: 'A pair of chestnut calf-leather gloves with ribbed knit cuffs and press-stud tabs, on a pale grey ground' },
    ],
  },
  {
    slug: 'the-reading-coat',
    name: 'The Reading Coat',
    fabricLine: 'in loden wool',
    side: 'men',
    category: 'coats-jackets',
    fabric: 'loden',
    priceRupees: 59_500,
    gstRule: APPAREL,
    hsn: '6201',
    sizeSystem: 'men-chest',
    sizes: MEN_COAT_SIZES,
    colours: [{ name: 'Loden', hex: '#5B5E45', stock: [2, 1, 4, 3, 0, 2] }],
    summary: 'A long overcoat in Tyrolean loden, with raglan sleeves, a fly front and deep patch pockets.',
    details: {
      description: [
        'A long overcoat in loden from the Tyrol, fulled and brushed so it sheds light rain and wind.',
        'Raglan sleeves for ease over a jacket, a fly front, a back vent and patch pockets deep enough for a paperback.',
      ],
      making: ['Cut one layer at a time', 'Bound inside seams', 'Hand-felled hem'],
      composition: 'Outer: 100% loden wool. Sleeve lining: 100% cupro.',
      lining: '100% cupro',
      care: DRY_CLEAN,
      countryOfOrigin: 'Portugal',
      styleCode: '0455-17',
      fit: 'Relaxed, with room for a jacket underneath. Take your usual chest size.',
      model: { heightCm: 185, size: '40' },
      measurements: coatMeasurements(
        [56, 58, 60, 62, 64, 66],
        [110, 111, 112, 113, 114, 115],
        [80, 81, 82, 83, 84, 85],
        [44, 45, 46, 47, 48, 49],
        MEN_COAT_SIZES,
      ),
    },
    label: 'New season',
    isNew: true,
    rating: 48,
    reviewCount: 27,
    images: [
      { src: '/images/products/reading-coat/1-full-length.jpg', role: 'main', alt: 'A man in a long loden overcoat walking past dried grasses in front of a rust wall' },
      { src: '/images/products/reading-coat/2-front.jpg', role: 'gallery', alt: 'The Reading Coat from the front, buttoned', caption: 'From the front.' },
      { src: '/images/products/reading-coat/3-turn.jpg', role: 'gallery', alt: 'The Reading Coat turning, showing the back vent', caption: 'From the side.' },
      { src: '/images/products/reading-coat/4-holding.jpg', role: 'gallery', alt: 'The Reading Coat worn open, hands in the pockets' },
      { src: '/images/products/reading-coat/6-collar.jpg', role: 'detail', alt: 'Close view of the loden collar and lapel', caption: 'The fabric, up close.' },
      { src: '/images/products/reading-coat/7-arms-folded.jpg', role: 'alternate', alt: 'The Reading Coat, arms folded, against an amber wall' },
    ],
  },
  {
    slug: 'the-moss-crew',
    name: 'The Moss Crew',
    fabricLine: 'in lambswool',
    side: 'men',
    category: 'knitwear',
    fabric: 'lambswool',
    priceRupees: 14_500,
    gstRule: APPAREL,
    hsn: '6110',
    sizeSystem: 'men-letter',
    sizes: MEN_KNIT_SIZES,
    colours: [{ name: 'Moss', hex: '#6B7A4F', stock: [4, 6, 5, 3] }],
    summary: 'A crew-neck jumper in two-ply lambswool from the Scottish Borders.',
    details: {
      description: ['A crew-neck jumper in two-ply lambswool, knitted and linked in the Scottish Borders.'],
      composition: '100% lambswool.',
      care: HAND_WASH,
      countryOfOrigin: 'United Kingdom',
      styleCode: '0701-44',
      fit: 'Regular fit. Take your usual size.',
      model: { heightCm: 183, size: 'M' },
    },
    rating: 47,
    reviewCount: 35,
    images: [
      { src: '/images/products/moss-crew/1-main.jpg', role: 'main', alt: 'A man in a moss-green lambswool crew-neck jumper and khaki chinos against a pale wall' },
    ],
  },
  {
    slug: 'the-merino-crew',
    name: 'The Merino Crew',
    fabricLine: 'in fine merino',
    side: 'men',
    category: 'knitwear',
    priceRupees: 18_500,
    gstRule: APPAREL,
    hsn: '6110',
    sizeSystem: 'men-letter',
    sizes: MEN_KNIT_SIZES,
    colours: [{ name: 'Ink', hex: '#22273A', stock: [3, 5, 5, 2] }],
    summary: 'A fine-gauge crew-neck jumper in extra-fine merino, smooth enough to wear under tailoring.',
    details: {
      description: ['A fine-gauge crew neck in extra-fine merino, smooth enough to wear under a jacket or coat.'],
      composition: '100% extra-fine merino wool.',
      care: HAND_WASH,
      countryOfOrigin: 'Italy',
      styleCode: '0705-09',
      fit: 'Regular fit. Take your usual size.',
      model: { heightCm: 185, size: 'M' },
    },
    rating: 48,
    reviewCount: 22,
    images: [
      { src: '/images/products/merino-crew/1-main.jpg', role: 'main', alt: 'A man in a black fine-merino crew-neck jumper against a pale grey wall' },
    ],
  },
]
