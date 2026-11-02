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

/** As on the Product board's care label, in the order shown there. */
const DRY_CLEAN: CareInstruction[] = [
  { symbol: 'do-not-wash', label: 'Do not wash' },
  { symbol: 'do-not-bleach', label: 'Do not bleach' },
  { symbol: 'iron-low', label: 'Iron at low heat' },
  { symbol: 'dry-clean', label: 'Dry clean only' },
  { symbol: 'do-not-tumble', label: 'Do not tumble dry' },
]

const HAND_WASH: CareInstruction[] = [
  { symbol: 'hand-wash', label: 'Hand wash cold' },
  { symbol: 'do-not-bleach', label: 'Do not bleach' },
  { symbol: 'do-not-tumble', label: 'Do not tumble dry; dry flat' },
  { symbol: 'iron-low', label: 'Iron at low heat' },
]

const WOMEN_SIZES = ['XS', 'S', 'M', 'L', 'XL']
const MEN_KNIT_SIZES = ['S', 'M', 'L', 'XL']
const MEN_COAT_SIZES = ['36', '38', '40', '42', '44', '46']
const APPAREL: GstRule = { kind: 'apparel' }

/** The month the current stock was imported, for "Product details" (Legal Metrology). Stand-in. */
const IMPORTED = 'September 2026'

/**
 * A coat's measurements, laid flat, against the three points on its technical drawing (Product
 * and SizeGuide boards): A chest, B length from the centre back of the collar, C sleeve.
 */
const coatMeasurements = (chest: number[], length: number[], sleeve: number[], sizes = WOMEN_SIZES) => [
  { label: 'Chest, laid flat', point: 'A', bySize: Object.fromEntries(sizes.map((s, i) => [s, chest[i]!])) },
  { label: 'Length, centre back', point: 'B', bySize: Object.fromEntries(sizes.map((s, i) => [s, length[i]!])) },
  { label: 'Sleeve, shoulder to cuff', point: 'C', bySize: Object.fromEntries(sizes.map((s, i) => [s, sleeve[i]!])) },
]

const WORKSHOP = 'Cut and sewn by a family workshop in Guimarães, Portugal'
const WOOL_CARE = 'Brush after wearing and rest it for a day between wears. Through the monsoon, store it in its cotton bag with cedar, never in plastic.'

export const FABRICS = [
  {
    slug: 'double-faced-wool',
    name: 'Double-faced wool',
    origin: 'Biella, Italy',
    weight: '620 g per metre',
    usedFor: 'Coats',
    description:
      'Two layers of wool woven together as one, so the edges can be separated, turned in and stitched by hand. Brushed on both faces.',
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
    // With Men only the shop makes no dresses (spec SIDES.md §9); nothing shows until a linen piece is on sale.
    oneSide: { usedFor: { men: 'Shirts' } },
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
  { side: 'women', slug: 'coats-jackets', name: 'Coats & jackets', description: 'Wool and cotton coats, cut and sewn in Portugal and finished by hand.' },
  { side: 'women', slug: 'knitwear', name: 'Knitwear', description: 'Knits in fine merino.' },
  { side: 'women', slug: 'shirts-blouses', name: 'Shirts & blouses', description: 'Poplin, linen and silk.' },
  { side: 'women', slug: 'dresses', name: 'Dresses', description: 'Slips and dresses in washed silk.' },
  { side: 'women', slug: 'trousers-skirts', name: 'Trousers & skirts', description: 'Tailored trousers and skirts.' },
  { side: 'women', slug: 'accessories', name: 'Accessories', description: 'Gloves in calf leather, made in Italy.' },
  { side: 'men', slug: 'coats-jackets', name: 'Coats & jackets', description: 'Loden and wool coats for winter and for travel.' },
  { side: 'men', slug: 'tailoring', name: 'Tailoring', description: 'Jackets and trousers.' },
  { side: 'men', slug: 'knitwear', name: 'Knitwear', description: 'Lambswool and merino knits.' },
  { side: 'men', slug: 'shirts', name: 'Shirts', description: 'Cotton and linen shirts.' },
  { side: 'men', slug: 'trousers', name: 'Trousers', description: 'Wool and cotton trousers.' },
  { side: 'men', slug: 'accessories', name: 'Accessories', description: 'Gloves in calf leather, made in Italy.' },
  { side: 'unisex', slug: 'accessories', name: 'Accessories', description: 'Gloves in calf leather, made in Italy.' },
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
      'A long coat in double-faced wool from Biella, with a deep collar that lies flat or turns up and fastens at the throat.',
    details: {
      description: [
        'A long coat with a deep collar that lies flat or turns up and fastens at the throat. The double-faced wool is woven in Biella, Italy, and every edge is turned and stitched by hand.',
      ],
      features: [
        'Relaxed fit with a dropped shoulder',
        'Concealed horn-button fastening and two patch pockets',
        'Throat tab to fasten the collar when it is turned up',
        'Lined in cupro, so it slips easily over knitwear',
        WORKSHOP,
      ],
      composition: 'Outer: 100% virgin wool, double-faced. Lining: 100% cupro.',
      outer: '100% virgin wool, double-faced, from Biella, Italy, 620 g per metre',
      lining: '100% cupro',
      care: DRY_CLEAN,
      careNote: WOOL_CARE,
      countryOfOrigin: 'Portugal',
      importMonth: IMPORTED,
      styleCode: '0412-09',
      fit: 'Relaxed fit. Take your usual size, or size down for a closer fit.',
      guideNote: 'The coat has about 30 cm of room at the chest in every size, so it fits over knitwear.',
      model: { heightCm: 177, size: 'S', note: 'The coat falls to her lower calf, about 30 cm below the knee.' },
      measurements: coatMeasurements([56, 58, 60, 62, 64], [128, 130, 132, 134, 136], [60, 61, 62, 63, 64]),
      completeTheLook: ['the-roll-neck', 'the-driving-gloves', 'the-bias-slip'],
    },
    label: 'New season',
    isNew: true,
    rating: 48,
    reviewCount: 32,
    // In the order of the Product board's gallery. The full-length photograph is the card image;
    // the back view is the card's second view.
    images: [
      {
        src: '/images/products/ink-coat/2-front.jpg',
        role: 'gallery',
        alt: 'A woman in the Ink Coat over a black roll-neck, seen from the waist up, holding the front closed and looking to one side',
        caption: 'From the front.',
      },
      {
        src: '/images/products/ink-coat/1-full-length.jpg',
        role: 'main',
        alt: 'A woman in a long ink-black wool coat over a black roll-neck, standing full length among dried hogweed stems, holding an ice-cream cone',
        caption: 'Full length. On the model, it falls to the lower calf.',
      },
      {
        src: '/images/products/ink-coat/3-back.jpg',
        role: 'alternate',
        alt: 'A woman in the Ink Coat turning to look over her shoulder, showing the back and sleeve of the coat',
        caption: 'From the back. The dropped shoulder leaves room for knitwear underneath.',
      },
      {
        src: '/images/products/ink-coat/4-fabric.jpg',
        role: 'detail',
        alt: 'Close-up of the dark double-faced wool, showing a fine diagonal twill weave',
        caption: 'The fabric, up close. Double-faced virgin wool from Biella, Italy, 620 g per metre.',
      },
      {
        src: '/images/products/ink-coat/5-fog.jpg',
        role: 'gallery',
        alt: 'A woman in the Ink Coat and a black roll-neck, arms wrapped around herself, standing among dried hogweed stems in mist',
        caption: 'Worn closed. Styled with the Roll-neck in fine merino.',
      },
      {
        src: '/images/products/ink-coat/flat.svg',
        role: 'flat',
        alt: 'Technical drawing of the Ink Coat from the front, marked A for chest, B for length and C for sleeve',
        caption: 'A for chest, B for length and C for sleeve.',
      },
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
      ],
      features: [
        'Straight fit, with a belt that ties or runs through the loops at the back',
        'Storm flap and back yoke',
        'Two bellows pockets with button flaps',
        'Lined in cotton',
        WORKSHOP,
      ],
      composition: '100% cotton with a paraffin wax finish. Lining: 100% cotton.',
      outer: '100% cotton with a paraffin wax finish',
      lining: '100% cotton',
      care: [
        { symbol: 'do-not-wash', label: 'Do not wash; sponge clean' },
        { symbol: 'do-not-bleach', label: 'Do not bleach' },
        { symbol: 'iron-low', label: 'Do not iron the waxed side' },
        { symbol: 'do-not-tumble', label: 'Do not tumble dry' },
      ],
      careNote: 'Sponge off marks with cold water and hang it to dry away from heat. Re-wax once a year, or ask us to do it for you.',
      countryOfOrigin: 'Portugal',
      importMonth: IMPORTED,
      styleCode: '0388-21',
      fit: 'Straight through the body. Take your usual size.',
      model: { heightCm: 172, size: 'S' },
      measurements: coatMeasurements([53, 55, 57, 59, 61], [108, 110, 112, 114, 116], [59, 60, 61, 62, 63]),
      completeTheLook: ['the-bias-slip', 'the-roll-neck', 'the-driving-gloves'],
    },
    label: 'New season',
    isNew: true,
    rating: 47,
    reviewCount: 18,
    images: [
      {
        src: '/images/products/field-trench/1-full-length.jpg',
        role: 'main',
        alt: 'A woman in an olive waxed-cotton trench coat, seen full length from the side among daffodils and budding branches',
        caption: 'Full length.',
      },
      {
        src: '/images/products/field-trench/2-front.jpg',
        role: 'alternate',
        alt: 'A woman in the Field Trench from the front, belted at the waist, hands in the pockets',
        caption: 'From the front.',
      },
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
        'A double-breasted overcoat in a small brown and cream check woven from Shetland wool. Worn open over a dress or closed to the collar.',
      ],
      features: [
        'Generous fit through the body',
        'Wide peak lapels',
        'Half belt at the back and two flapped pockets',
        'Lined in cupro',
        WORKSHOP,
      ],
      composition: 'Outer: 100% Shetland wool. Lining: 100% cupro.',
      outer: '100% Shetland wool, woven in a small check',
      lining: '100% cupro',
      care: DRY_CLEAN,
      careNote: WOOL_CARE,
      countryOfOrigin: 'Portugal',
      importMonth: IMPORTED,
      styleCode: '0391-14',
      fit: 'Generous through the body. Size down for a closer fit.',
      model: { heightCm: 172, size: 'S' },
      measurements: coatMeasurements([56, 58, 60, 62, 64], [110, 112, 114, 116, 118], [60, 61, 62, 63, 64]),
      completeTheLook: ['the-bias-slip', 'the-roll-neck', 'the-driving-gloves'],
    },
    rating: 49,
    reviewCount: 11,
    images: [
      {
        src: '/images/products/check-overcoat/1-full-length.jpg',
        role: 'main',
        alt: 'A woman in a long brown and cream check overcoat worn open over a sage slip dress, seen full length among daffodils and budding branches',
        caption: 'Full length.',
      },
      {
        src: '/images/products/check-overcoat/2-front.jpg',
        role: 'alternate',
        alt: 'The Check Overcoat from the front, waist up, showing the wide lapels',
        caption: 'From the front.',
      },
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
        'A slip cut on the bias in washed silk, so it follows the body without clinging. Worn alone in the heat, or under a coat in winter.',
      ],
      features: [
        'Cut on the bias, close at the bust and falling straight from the waist',
        'Fine adjustable straps',
        'Covered buttons down the front',
        'French seams and a hand-rolled hem',
        WORKSHOP,
      ],
      composition: '100% silk crepe de chine, washed.',
      outer: '100% silk crepe de chine from Como, Italy, washed after dyeing',
      care: HAND_WASH,
      careNote: 'Wash by hand in cold water with a mild detergent, roll it in a towel and dry it flat in the shade.',
      countryOfOrigin: 'Portugal',
      importMonth: IMPORTED,
      styleCode: '0277-33',
      fit: 'Close at the bust, falling straight from the waist. Take your usual size.',
      model: { heightCm: 172, size: 'S' },
      completeTheLook: ['the-ecru-trench', 'the-check-overcoat', 'the-driving-gloves'],
    },
    label: 'Hand-finished',
    rating: 46,
    reviewCount: 24,
    images: [
      {
        src: '/images/products/bias-slip/1-main.jpg',
        role: 'main',
        alt: 'A woman in a sage silk slip dress with a beige trench coat slipping from her shoulders',
        caption: 'In sage, under a trench.',
      },
      {
        src: '/images/products/bias-slip/2-portrait.jpg',
        role: 'alternate',
        alt: 'The Bias Slip in sage, seen close from the front, showing the fine straps and covered buttons',
        caption: 'The neckline and straps.',
      },
      {
        src: '/images/products/bias-slip/3-back.jpg',
        role: 'gallery',
        alt: 'A woman in the Bias Slip in sage, seen full length with a beige trench coat held off her shoulders, among daffodils',
        caption: 'Full length.',
      },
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
        'A long trench in undyed cotton gabardine, woven tightly enough to keep off a light shower. Lighter than a wool coat, for milder cities and travel.',
      ],
      features: [
        'Relaxed fit with a loose belt',
        'Ring-buckle cuff straps',
        'Storm flap and a collar that can be worn up',
        'Lined in cotton',
        WORKSHOP,
      ],
      composition: '100% cotton gabardine, undyed. Lining: 100% cotton.',
      outer: '100% cotton gabardine, undyed',
      lining: '100% cotton',
      care: DRY_CLEAN,
      careNote: 'Hang it to air after wearing. Store it in its cotton bag, never in plastic.',
      countryOfOrigin: 'Portugal',
      importMonth: IMPORTED,
      styleCode: '0386-02',
      fit: 'Relaxed. Take your usual size.',
      model: { heightCm: 172, size: 'S' },
      measurements: coatMeasurements([54, 56, 58, 60, 62], [116, 118, 120, 122, 124], [60, 61, 62, 63, 64]),
      completeTheLook: ['the-bias-slip', 'the-roll-neck', 'the-driving-gloves'],
    },
    rating: 47,
    reviewCount: 9,
    images: [
      {
        src: '/images/products/ecru-trench/1-full-length.jpg',
        role: 'main',
        alt: 'A woman in a long ecru cotton trench coat over a sage slip dress, seen full length among daffodils and budding branches',
        caption: 'Full length.',
      },
      {
        src: '/images/products/ecru-trench/2-front.jpg',
        role: 'alternate',
        alt: 'The Ecru Trench from the front, held open, with a bunch of daffodils',
        caption: 'From the front.',
      },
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
      ],
      features: [
        'Full through the back, with a deep inverted pleat',
        'Raglan sleeves',
        'A wide collar that can be worn up',
        'Lined in cupro',
        WORKSHOP,
      ],
      composition: '100% cotton twill. Lining: 100% cupro.',
      outer: '100% cotton twill',
      lining: '100% cupro',
      care: DRY_CLEAN,
      careNote: 'Hang it to air after wearing. Store it in its cotton bag, never in plastic.',
      countryOfOrigin: 'Portugal',
      importMonth: IMPORTED,
      styleCode: '0394-07',
      fit: 'Full through the back. Take your usual size.',
      measurements: coatMeasurements([55, 57, 59, 61, 63], [104, 106, 108, 110, 112], [59, 60, 61, 62, 63]),
      completeTheLook: ['the-roll-neck', 'the-bias-slip', 'the-driving-gloves'],
    },
    rating: 45,
    reviewCount: 6,
    images: [
      {
        src: '/images/products/swing-trench/1-back.jpg',
        role: 'main',
        alt: 'A woman in a stone cotton trench coat, seen full length from behind against a white studio wall',
        caption: 'From the back. The pleat opens as the coat moves.',
      },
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
      features: ['Close fit', 'Fine-gauge knit with ribbed cuffs and hem', 'A roll neck that folds once or sits high'],
      composition: '100% extra-fine merino wool.',
      outer: '100% extra-fine merino wool',
      care: HAND_WASH,
      careNote: 'Wash by hand in cold water, press out the water in a towel and dry it flat.',
      countryOfOrigin: 'Italy',
      importMonth: IMPORTED,
      styleCode: '0612-09',
      fit: 'Close-fitting. Size up for a looser fit.',
      completeTheLook: ['the-ink-coat', 'the-check-overcoat', 'the-driving-gloves'],
    },
    rating: 48,
    reviewCount: 41,
    images: [
      {
        src: '/images/products/roll-neck/1-detail.jpg',
        role: 'main',
        alt: 'Close view of a black fine-merino roll-neck worn under a black wool coat, a hand holding an ice-cream cone',
        caption: 'Worn under the Ink Coat.',
      },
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
      description: [
        'Unlined gloves in soft calf leather, stitched on the outside so the seams sit flat against the hand.',
      ],
      features: ['Unlined, for a close fit', 'Ribbed wool knit cuff', 'Press-stud tab at the wrist'],
      composition: '100% calf leather. Cuff: 100% wool.',
      outer: '100% calf leather, with a 100% wool knit cuff',
      care: [{ symbol: 'do-not-wash', label: 'Do not wash; wipe with a soft dry cloth' }],
      careNote: 'Let them dry naturally if they get wet, away from heat, and feed the leather once a season.',
      countryOfOrigin: 'Italy',
      importMonth: IMPORTED,
      styleCode: '0901-31',
      fit: 'Measure around the knuckles, excluding the thumb.',
      completeTheLook: ['the-reading-coat', 'the-ink-coat', 'the-moss-crew'],
    },
    rating: 49,
    reviewCount: 57,
    images: [
      {
        src: '/images/products/driving-gloves/1-still-life.jpg',
        role: 'main',
        alt: 'A pair of chestnut calf-leather gloves with ribbed knit cuffs and press-stud tabs, on a pale grey ground',
        caption: 'The pair.',
      },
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
    summary: 'A long, relaxed overcoat in Tyrolean loden, cut to wear over a jacket.',
    details: {
      description: [
        'A long, relaxed overcoat in Tyrolean loden, cut to wear over a jacket. The fulled wool is dense enough to keep off wind and light rain, and it softens with every season of wear.',
      ],
      features: [
        'Relaxed fit with a dropped shoulder',
        'Falls below the knee',
        'Concealed horn-button front',
        'Two deep side pockets',
        'Inside seams bound in cotton tape',
        WORKSHOP,
      ],
      composition: 'Outer: 100% wool loden. Lining: sleeves and yoke in 100% cupro.',
      outer: '100% wool loden from Tyrol, Austria, 540 g per metre',
      lining: 'Sleeves and yoke in 100% cupro',
      care: DRY_CLEAN,
      careNote: 'Brush after wearing and hang it to air. Through the monsoon, store it in its cotton bag with cedar, never in plastic.',
      countryOfOrigin: 'Portugal',
      importMonth: IMPORTED,
      styleCode: '0527-31',
      fit: 'Relaxed fit, cut to wear over a jacket. We recommend your usual size.',
      model: { heightCm: 185, size: '40' },
      measurements: coatMeasurements([56, 58, 60, 62, 64, 66], [108, 110, 112, 114, 116, 118], [62, 64, 65, 67, 68, 70], MEN_COAT_SIZES),
      completeTheLook: ['the-moss-crew', 'the-driving-gloves', 'the-merino-crew'],
    },
    label: 'New season',
    isNew: true,
    rating: 48,
    reviewCount: 27,
    // In the order of the MProduct board's gallery.
    images: [
      {
        src: '/images/products/reading-coat/1-full-length.jpg',
        role: 'main',
        alt: 'A man in the Reading Coat, a long loden overcoat, walking past dried grasses in front of a rust wall, seen full length',
        caption: 'Full length.',
      },
      {
        src: '/images/products/reading-coat/2-front.jpg',
        role: 'alternate',
        alt: 'A man in the Reading Coat seen from the front, arms folded across the coat',
        caption: 'From the front.',
      },
      {
        src: '/images/products/reading-coat/3-turn.jpg',
        role: 'gallery',
        alt: 'A man turning away, showing the back and shoulder of the loden coat',
        caption: 'From the back. The dropped shoulder leaves room for a jacket underneath.',
      },
      {
        src: '/images/products/reading-coat/4-holding.jpg',
        role: 'gallery',
        alt: 'A man holding the front of the loden coat closed with one hand',
        caption: 'Worn closed.',
      },
      {
        src: '/images/products/reading-coat/5-seated.jpg',
        role: 'gallery',
        alt: 'A man seated in the loden coat, holding it closed at the chest',
        caption: 'Seated.',
      },
      {
        src: '/images/products/reading-coat/6-collar.jpg',
        role: 'gallery',
        alt: 'A half-length view of the loden coat, showing the collar and shoulder, one arm across the chest',
        caption: 'The collar and shoulder.',
      },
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
      features: ['Regular fit', 'Ribbed crew neck, cuffs and hem', 'Linked seams, so the neck sits flat'],
      composition: '100% lambswool.',
      outer: '100% lambswool, two-ply, from Hawick, Scotland',
      care: HAND_WASH,
      careNote: 'Wash by hand in cold water, press out the water in a towel and dry it flat. Fold it; never hang knitwear.',
      countryOfOrigin: 'United Kingdom',
      importMonth: IMPORTED,
      styleCode: '0701-44',
      fit: 'Regular fit. Take your usual size.',
      model: { heightCm: 183, size: 'M' },
      completeTheLook: ['the-reading-coat', 'the-driving-gloves'],
    },
    rating: 47,
    reviewCount: 35,
    images: [
      {
        src: '/images/products/moss-crew/1-main.jpg',
        role: 'main',
        alt: 'A man in a moss-green lambswool crew-neck jumper and khaki chinos, standing against a dusty pink wall',
        caption: 'Full length.',
      },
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
      features: ['Regular fit', 'Fine-gauge knit with ribbed cuffs and hem'],
      composition: '100% extra-fine merino wool.',
      outer: '100% extra-fine merino wool',
      care: HAND_WASH,
      careNote: 'Wash by hand in cold water, press out the water in a towel and dry it flat. Fold it; never hang knitwear.',
      countryOfOrigin: 'Italy',
      importMonth: IMPORTED,
      styleCode: '0705-09',
      fit: 'Regular fit. Take your usual size.',
      model: { heightCm: 185, size: 'M' },
      completeTheLook: ['the-reading-coat', 'the-driving-gloves'],
    },
    rating: 48,
    reviewCount: 22,
    images: [
      {
        src: '/images/products/merino-crew/1-main.jpg',
        role: 'main',
        alt: 'A man in a black fine-merino crew-neck jumper against a pale grey wall',
        caption: 'From the front.',
      },
    ],
  },
]
