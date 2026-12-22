/**
 * Database schema. All money columns are integer paise. Timestamps are stored with time zone
 * and presented in IST. Order and return lines keep a snapshot of what was sold, so later
 * catalogue edits never change an order's history.
 */

import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import type { MessageProblem } from '@/lib/admin-messages'
import type { DiscountRule } from '@/lib/discounts'
import type { GstRule } from '@/lib/gst'
import type { PaymentMethod } from '@/lib/order-summary'
import type { Fit, RejectionReason } from '@/lib/reviews'
import type { SizeSystem } from '@/lib/sizes'

const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' })

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())

/* ───────────────────────── Catalogue ───────────────────────── */

export const sideEnum = pgEnum('side', ['women', 'men', 'unisex'])
export const productStatusEnum = pgEnum('product_status', ['draft', 'active', 'archived'])
export const imageRoleEnum = pgEnum('image_role', ['main', 'alternate', 'gallery', 'detail', 'flat'])

export const categories = pgTable(
  'categories',
  {
    id: serial('id').primaryKey(),
    side: sideEnum('side').notNull(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    sort: integer('sort').notNull().default(0),
    /** Other words customers may type for it, read only by the shop's search. */
    searchWords: text('search_words'),
    /** What one item in it is called, "Shirt", "T-shirt": the products' generic name and the size guide's; null works it out from the category's address. */
    itemName: text('item_name'),
    /** What a new product in it starts with (Catalogue, Categories). */
    newProduct: jsonb('new_product').$type<NewProductDefaults>(),
    /** Hidden from the shop (its menu, collection page and lists) while staff prepare it; products keep it. */
    hidden: boolean('hidden').notNull().default(false),
    /** Catalogue, Categories: the version a form was opened at is checked on saving (no silent overwrite). */
    version: integer('version').notNull().default(1),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** Null for the starting catalogue, loaded by a script. */
    updatedBy: uuid('updated_by'),
  },
  (t) => [uniqueIndex('categories_side_slug').on(t.side, t.slug)],
)

export const fabrics = pgTable('fabrics', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  origin: text('origin').notNull(),
  weight: text('weight'),
  description: text('description').notNull(),
  swatchImage: text('swatch_image').notNull(),
  /** An uploaded swatch's size (a built-in photograph's is in src/data/images.json). */
  swatchWidth: integer('swatch_width'),
  swatchHeight: integer('swatch_height'),
  /** What the swatch shows, for screen readers; null reads "<name>, close up". */
  swatchAlt: text('swatch_alt'),
  usedFor: text('used_for').notNull(),
  /** "Wording for one side" (spec SIDES.md §9, §12.2): `{ usedFor?: { women?, men? }, description?: { women?, men? } }`. */
  oneSide: jsonb('one_side').$type<FabricOneSide>().notNull().default({}),
  sort: integer('sort').notNull().default(0),
  /** Catalogue, Fabrics: the version a form was opened at is checked on saving (no silent overwrite). */
  version: integer('version').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  /** Null for the starting catalogue, loaded by a script. */
  updatedBy: uuid('updated_by'),
})

/** A fabric's words while the shop sells one side; a version left out keeps the main words. */
export interface FabricOneSide {
  usedFor?: { women?: string; men?: string }
  description?: { women?: string; men?: string }
}

export interface CareInstruction {
  /** ISO 3758 symbol key, drawn by the CareSymbol component. */
  symbol:
    | 'machine-wash-30'
    | 'machine-wash-30-gentle'
    | 'machine-wash-40'
    | 'hand-wash'
    | 'do-not-wash'
    | 'do-not-bleach'
    | 'do-not-tumble'
    | 'tumble-dry-low'
    | 'line-dry-shade'
    | 'dry-flat'
    | 'iron-medium'
    | 'iron-low'
    | 'do-not-iron'
    | 'do-not-dry-clean'
    | 'dry-clean'
  label: string
}

/** What a category gives a new product to start with; staff may change each on the product. */
export interface NewProductDefaults {
  hsn?: string
  gstRule?: GstRule
  sizeSystem?: SizeSystem
  fabricId?: number
  care?: CareInstruction[]
  careNote?: string
}

export interface ProductDetails {
  /** What one item is called ("Kurta"), when it differs from its category's word (`categories.item_name`). */
  genericName?: string
  composition: string
  /** The fabric in full, for "Fabric & care": "100% cotton Oxford, woven in Ahmedabad, Gujarat, 140 g per square metre". */
  outer?: string
  lining?: string
  care: CareInstruction[]
  /** How to look after it between washes ("Wash it inside out with similar colours…"). */
  careNote?: string
  countryOfOrigin: string
  /** For goods made in India (Legal Metrology): the month and year of manufacture, "September 2026". */
  manufactureMonth?: string
  /** For imported goods (Legal Metrology): "September 2026". */
  importMonth?: string
  styleCode: string
  /** Under the size buttons and in "Size & fit": "Regular fit. We recommend your usual size." */
  fit?: string
  /** The size guide's note on ease: "In your size, the shirt is 5 to 9 cm bigger around the chest than your body measurement, for a comfortable regular fit." */
  guideNote?: string
  /** Paragraphs for the Description accordion. */
  description: string[]
  /** The points listed under the description ("Button-down collar"). */
  features?: string[]
  /** Short "how it is made" lines. */
  making?: string[]
  /** `note` says where the piece falls on the model ("The shirt ends at the top of his hips."). Shirts photographed laid flat have none. */
  model?: { heightCm: number; size: string; note?: string }
  /** Garment measurements in cm, by size, for the size guide. */
  measurements?: { label: string; point: string; bySize: Record<string, number> }[]
  /** "Complete the look": slugs of pieces chosen to wear with this one, in order. */
  completeTheLook?: string[]
  /** "You may also like", chosen by hand, in order; absent, the shop chooses. */
  alsoLike?: string[]
  /** Who made or packed it, when that is not the store itself: "Product details" then names both. */
  maker?: { name: string; address: string }
  /** How many pieces one item holds, from 2 (a pack); absent for a single piece. */
  piecesInPack?: number
  /** More facts for "Product details", in order. */
  facts?: { label: string; text: string }[]
  /** Cannot be returned or exchanged for a change of mind: said before buying, and kept with each order. */
  noReturns?: boolean
  /** For search engines and shared links, each in place of what the page says by itself; `imageId` is one of its photographs. */
  sharing?: { title?: string; description?: string; imageId?: number }
}

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    fabricLine: text('fabric_line').notNull(),
    side: sideEnum('side').notNull(),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id),
    fabricId: integer('fabric_id').references(() => fabrics.id),
    /**
     * What customers pay, for every colour and size: a variant has no price of its own, so the
     * price history (`product_prices`) is kept per product.
     */
    price: integer('price').notNull(),
    /**
     * The regular price while staff have set a sale price (`price` is then the sale price): the
     * MRP the product page declares, which the price charged never exceeds. It is never shown as a
     * "was" price: that is `prior_price`.
     */
    compareAtPrice: integer('compare_at_price'),
    /**
     * The prior price of the reduction the shop announces (E-Commerce Rules 2020, rule 4(13) as
     * amended in 2026): the lowest price the product was offered at in the 30 days before the
     * reduction began, worked out by src/lib/prior-price.ts when the price changed, never typed.
     * Null while no reduction is announced: then there is no "was" price, no place in Sale and no
     * sale price in structured data. Stored, so the catalogue's cached reads need no clock.
     */
    priorPrice: integer('prior_price'),
    /** When the announced reduction began: the moment its price was first offered. */
    reducedSince: timestamp('reduced_since', { withTimezone: true }),
    gstRule: jsonb('gst_rule').$type<GstRule>().notNull(),
    hsn: text('hsn').notNull(),
    sizeSystem: text('size_system').$type<SizeSystem>().notNull(),
    summary: text('summary').notNull(),
    /** Other words customers may type for it, read only by the shop's search. */
    searchWords: text('search_words'),
    details: jsonb('details').$type<ProductDetails>().notNull(),
    /** One woven label at most on cards: "New season", "Bestseller". Stock labels are derived. */
    label: text('label'),
    isNew: boolean('is_new').notNull().default(false),
    status: productStatusEnum('status').notNull().default('active'),
    rating: integer('rating_tenths'),
    reviewCount: integer('review_count').notNull().default(0),
    sort: integer('sort').notNull().default(0),
    /** Its details form: the version it was opened at is checked on saving (no silent overwrite). */
    version: integer('version').notNull().default(1),
    /** Its details form as each member of staff last sent it with Preview changes, by their id (the columns a save would write); theirs goes once they save. Read by the office's preview only. */
    previewDetails: jsonb('preview_details').$type<Record<string, unknown>>(),
    search: tsvector('search').generatedAlwaysAs(
      sql`to_tsvector('english', coalesce(name,'') || ' ' || coalesce(fabric_line,'') || ' ' || coalesce(summary,''))`,
    ),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('products_search_idx').using('gin', t.search),
    index('products_category_idx').on(t.categoryId),
    // A sale price is below the regular price, so the price charged never exceeds the MRP.
    check('products_sale_below_regular', sql`${t.compareAtPrice} is null or ${t.price} < ${t.compareAtPrice}`),
    // A reduction is announced only with a sale price set, below its prior price, with its start.
    check(
      'products_reduction',
      sql`(${t.priorPrice} is null and ${t.reducedSince} is null) or (${t.priorPrice} > ${t.price} and ${t.reducedSince} is not null and ${t.compareAtPrice} is not null)`,
    ),
  ],
)

/**
 * The prices each product was offered at in the shop, from when to when (E-Commerce Rules 2020,
 * rule 4(13) as amended in 2026; src/lib/prior-price.ts reads them): a row opens when the product
 * goes into the shop (published) or its selling price, or the "was" price shown with it, changes
 * while it is there, and closes when either changes again or the product leaves the shop (a draft
 * or archived product is not offered). Written in the same transaction as the change
 * (src/server/price-history.ts; the seed and the browser fixtures write their own). `prior_price`
 * records the "was" price shown with the price, so the history also says what the shop claimed.
 * Prices are per product: variants have none of their own.
 */
export const productPrices = pgTable(
  'product_prices',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    /** What customers paid while the row was open. */
    price: integer('price').notNull(),
    /** The "was" price shown beside it; null when no reduction was announced. */
    priorPrice: integer('prior_price'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    /** Null while the product is still offered at this price. */
    endsAt: timestamp('ends_at', { withTimezone: true }),
  },
  (t) => [
    index('product_prices_product_idx').on(t.productId, t.startsAt),
    // One open period per product at a time.
    uniqueIndex('product_prices_one_open').on(t.productId).where(sql`${t.endsAt} is null`),
    check('product_prices_period', sql`${t.endsAt} is null or ${t.endsAt} >= ${t.startsAt}`),
    check('product_prices_prior_above_price', sql`${t.priorPrice} is null or ${t.priorPrice} > ${t.price}`),
  ],
)

export const productColours = pgTable('product_colours', {
  id: serial('id').primaryKey(),
  productId: integer('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  hex: text('hex').notNull(),
  /** The colour family the shop's colour filter lists it under ("Blue"); null lists its own name. */
  family: text('family'),
  /** Not offered in the shop: nowhere on it, and kept for orders and history. */
  hidden: boolean('hidden').notNull().default(false),
  sort: integer('sort').notNull().default(0),
})

export const productImages = pgTable('product_images', {
  id: serial('id').primaryKey(),
  productId: integer('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  colourId: integer('colour_id').references(() => productColours.id, { onDelete: 'set null' }),
  role: imageRoleEnum('role').notNull(),
  src: text('src').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  alt: text('alt').notNull(),
  caption: text('caption'),
  credit: text('credit'),
  /** The point kept in view in a 4:5 frame, as a CSS position ("50% 20%"); null is the centre. */
  position: text('position'),
  sort: integer('sort').notNull().default(0),
})

export const variants = pgTable(
  'variants',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    colourId: integer('colour_id')
      .notNull()
      .references(() => productColours.id, { onDelete: 'cascade' }),
    size: text('size').notNull(),
    sku: text('sku').notNull().unique(),
    stock: integer('stock').notNull().default(0),
    /** This colour in this size is not offered in the shop (the size may be in other colours). */
    hidden: boolean('hidden').notNull().default(false),
    /** The size is not offered in any colour: the same on every row of the product's size. */
    sizeHidden: boolean('size_hidden').notNull().default(false),
    sort: integer('sort').notNull().default(0),
  },
  (t) => [uniqueIndex('variants_product_colour_size').on(t.productId, t.colourId, t.size)],
)

/* ───────────────────────── Customers and sessions ───────────────────────── */

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** E.164, for example +919820041873. It signs the customer in, so it is kept only once a code sent to it has been confirmed; a number given at checkout stays on the order. */
    mobile: text('mobile').unique(),
    /** Where order confirmations go. Until a code sent to it has been confirmed it is only that: it signs no one in, and other accounts may give the same address. */
    email: text('email'),
    /** When a code sent to `email` was confirmed: from then on the address signs the customer in, and belongs to this account alone. */
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    name: text('name'),
    /** No longer read: customers sign in with a one-time code. */
    passwordHash: text('password_hash'),
    marketingEmailConsentAt: timestamp('marketing_email_consent_at', { withTimezone: true }),
    marketingWhatsappConsentAt: timestamp('marketing_whatsapp_consent_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('users_created_idx').on(t.createdAt),
    uniqueIndex('users_email_verified_idx')
      .on(t.email)
      .where(sql`${t.emailVerifiedAt} is not null`),
  ],
)

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 of the cookie token; the token itself is never stored. */
    id: text('id').primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
)

export const otpChallenges = pgTable(
  'otp_challenges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Where the code went: a mobile number (E.164) or an email address (lower case). */
    mobile: text('mobile'),
    email: text('email'),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('otp_mobile_idx').on(t.mobile, t.createdAt),
    index('otp_email_idx').on(t.email, t.createdAt),
    check('otp_one_address', sql`num_nonnulls(${t.mobile}, ${t.email}) = 1`),
  ],
)

export const addresses = pgTable('addresses', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  fullName: text('full_name').notNull(),
  mobile: text('mobile').notNull(),
  pin: text('pin').notNull(),
  line1: text('line1').notNull(),
  line2: text('line2').notNull(),
  landmark: text('landmark'),
  city: text('city').notNull(),
  stateCode: text('state_code').notNull(),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: createdAt(),
})

/* ───────────────────────── Discounts ───────────────────────── */

export const discountKindEnum = pgEnum('discount_kind', ['code', 'offer'])

/**
 * Discount codes and offers (STITCHFORD.md §6): their terms, as src/lib/discounts.ts reads them. The
 * office's Discounts section writes them. How often one was used is never stored: it is counted from
 * the orders placed with it, so an order that is cancelled, or never paid for, gives its use back.
 */
export const discounts = pgTable(
  'discounts',
  {
    id: serial('id').primaryKey(),
    kind: discountKindEnum('kind').notNull(),
    /** What the customer enters, in capitals and figures; null for an offer, which applies by itself. */
    code: text('code').unique(),
    rule: jsonb('rule').$type<DiscountRule>().notNull(),
    /** What its label calls the items it covers, a plural inside a sentence: "shirts", "linen shirts". */
    goods: text('goods').notNull(),
    minimumGoods: integer('minimum_goods').notNull().default(0),
    firstOrderOnly: boolean('first_order_only').notNull().default(false),
    /** The most orders that can use a code, in all and for one customer; null for no limit. */
    totalLimit: integer('total_limit'),
    customerLimit: integer('customer_limit'),
    /** The categories it covers; empty: every category. */
    categoryIds: integer('category_ids').array().notNull().default([]),
    includesSale: boolean('includes_sale').notNull().default(false),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    /** The moment it stops: midnight after its last day, for one that ends with a day. */
    endsAt: timestamp('ends_at', { withTimezone: true }),
    /** Off: paused in the office. */
    active: boolean('active').notNull().default(true),
    /** The version a form was opened at is checked on saving (no silent overwrite). */
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('discounts_code_or_offer', sql`(${t.kind} = 'code') = (${t.code} is not null)`),
    check('discounts_code_written', sql`${t.code} ~ '^[A-Z0-9]{3,20}$'`),
    check('discounts_ends_after_start', sql`${t.startsAt} is null or ${t.endsAt} is null or ${t.endsAt} > ${t.startsAt}`),
    check('discounts_minimum_not_negative', sql`${t.minimumGoods} >= 0`),
    check('discounts_limits_positive', sql`(${t.totalLimit} is null or ${t.totalLimit} > 0) and (${t.customerLimit} is null or ${t.customerLimit} > 0)`),
    // Who and how often are asked of a code only: an offer applies to every bag that meets its terms.
    check('discounts_limits_on_codes', sql`${t.kind} = 'code' or (${t.totalLimit} is null and ${t.customerLimit} is null and not ${t.firstOrderOnly})`),
  ],
)

/* ───────────────────────── Bag and wishlist ───────────────────────── */

export const carts = pgTable('carts', {
  id: uuid('id').primaryKey().defaultRandom(),
  sessionId: text('session_id')
    .unique()
    .references(() => sessions.id, { onDelete: 'set null' }),
  userId: uuid('user_id')
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** The discount code entered, in capitals. It is judged again whenever the bag is read. */
  discountCode: text('discount_code'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const cartLines = pgTable(
  'cart_lines',
  {
    id: serial('id').primaryKey(),
    cartId: uuid('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    variantId: integer('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull(),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('cart_lines_cart_variant').on(t.cartId, t.variantId)],
)

export const wishlistItems = pgTable(
  'wishlist_items',
  {
    id: serial('id').primaryKey(),
    sessionId: text('session_id').references(() => sessions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    colourId: integer('colour_id').references(() => productColours.id, { onDelete: 'set null' }),
    size: text('size'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('wishlist_user_product').on(t.userId, t.productId),
    uniqueIndex('wishlist_session_product').on(t.sessionId, t.productId),
  ],
)

export const notifyRequests = pgTable(
  'notify_requests',
  {
    id: serial('id').primaryKey(),
    variantId: integer('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    contact: text('contact').notNull(),
    createdAt: createdAt(),
    notifiedAt: timestamp('notified_at', { withTimezone: true }),
  },
  // The requests still waiting for a size, for the stock list and the back-in-stock message.
  (t) => [index('notify_requests_variant_idx').on(t.variantId, t.notifiedAt)],
)

/* ───────────────────────── Orders, payments, delivery, returns ───────────────────────── */

/** Order numbers read SF-0419, SF-0420… (the seeded history ends at SF-0418). */
export const orderNumberSeq = pgSequence('order_number_seq', { startWith: 419 })
export const returnNumberSeq = pgSequence('return_number_seq', { startWith: 120 })

export const orderStatusEnum = pgEnum('order_status', [
  'pending_payment',
  'confirmed',
  'packed',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
])
export const paymentStatusEnum = pgEnum('payment_status', [
  'unpaid',
  'pending',
  'paid',
  'failed',
  'refunded',
  'partially_refunded',
  'cash_on_delivery',
])
/**
 * How an order is paid. 'emi' stays in the database's type only: Stitchford never offers EMI
 * (STITCHFORD.md §5), but Postgres drops a value from a type only by rebuilding it, and a database
 * from the shop this one was built from may hold older payments made by EMI. The columns' type in
 * the code (PaymentMethod, src/lib/order-summary.ts) leaves it out, so nothing writes it; an older
 * EMI payment reads as the card it was made on.
 */
export const paymentMethodEnum = pgEnum('payment_method', ['upi', 'card', 'netbanking', 'emi', 'cod'])
export const deliveryMethodEnum = pgEnum('delivery_method', ['standard', 'express'])

export interface AddressSnapshot {
  fullName: string
  mobile: string
  pin: string
  line1: string
  line2: string
  landmark?: string | null
  city: string
  stateCode: string
  stateName: string
}

/**
 * The seller as the order's GST invoice names them, kept when the order is placed: a GSTIN or
 * registered office changed later in the office applies to new orders only (CGST + SGST or IGST
 * follows the seller's state at the time).
 */
export interface SellerSnapshot {
  legalName: string
  registeredOffice: string
  gstin: string
  /** The company's CIN when the order was placed; none in orders placed before the shop kept it, or without one. */
  cin?: string
  /** The GST state code, the GSTIN's first two digits ("27"). */
  stateCode: string
}

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').notNull().unique(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    /** The browsing session that placed the order, so a guest can see its confirmation and pay. */
    sessionId: text('session_id').references(() => sessions.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    mobile: text('mobile').notNull(),
    status: orderStatusEnum('status').notNull().default('pending_payment'),
    paymentStatus: paymentStatusEnum('payment_status').notNull().default('unpaid'),
    paymentMethod: paymentMethodEnum('payment_method').$type<PaymentMethod>(),
    deliveryMethod: deliveryMethodEnum('delivery_method').notNull(),
    /*
     * The fees, as totals() gave them when the order was placed (src/lib/pricing.ts; STITCHFORD.md §5):
     * a fee changed later in the office applies to new orders only. Each includes its GST, taxed at
     * `fee_gst_rate`, the highest GST rate among the order's lines (orders placed before these
     * columns: an express charge taxed at 18%). `tax_total` includes the fees' GST.
     */
    deliveryFee: integer('delivery_fee').notNull(),
    /** Only on an order paid in cash on delivery. */
    codFee: integer('cod_fee').notNull().default(0),
    feeGstRate: integer('fee_gst_rate').notNull(),
    deliveryFeeTax: integer('delivery_fee_tax').notNull(),
    codFeeTax: integer('cod_fee_tax').notNull().default(0),
    /** The goods at their prices, before the discount. */
    subtotal: integer('subtotal').notNull(),
    /**
     * Taken off the goods by one code or offer (STITCHFORD.md §6), and shared between the lines
     * (`order_lines.discount`). What it was called then stays with the order: `discount_code` for a
     * code, and its terms in words ("Any 2 shirts for ₹1,799"). `discount_id` counts its uses.
     */
    discount: integer('discount').notNull().default(0),
    discountId: integer('discount_id').references(() => discounts.id, { onDelete: 'set null' }),
    discountCode: text('discount_code'),
    discountLabel: text('discount_label'),
    taxTotal: integer('tax_total').notNull(),
    cgst: integer('cgst').notNull().default(0),
    sgst: integer('sgst').notNull().default(0),
    igst: integer('igst').notNull().default(0),
    total: integer('total').notNull(),
    placeOfSupply: text('place_of_supply').notNull(),
    shippingAddress: jsonb('shipping_address').$type<AddressSnapshot>().notNull(),
    billingAddress: jsonb('billing_address').$type<AddressSnapshot>(),
    gstin: text('gstin'),
    /** What the customer asked of the delivery at checkout, while Settings, Policies offers it: for staff and the courier's label. */
    deliveryInstructions: text('delivery_instructions'),
    /** Who sold it (null for orders placed before the office managed the seller's details). */
    seller: jsonb('seller').$type<SellerSnapshot>(),
    /**
     * The return window promised when it was placed, in days from delivery: a window changed later
     * in the office applies to new orders (null for orders placed before: the store's window now).
     */
    returnDays: integer('return_days'),
    whatsappUpdates: boolean('whatsapp_updates').notNull().default(false),
    estimatedDelivery: date('estimated_delivery').notNull(),
    /** The day it is to be dispatched, worked out with the delivery date when it was placed; null in orders placed before this was kept. */
    dispatchBy: date('dispatch_by'),
    /** Stock is held until this time while the payment is open. */
    paymentDueBy: timestamp('payment_due_by', { withTimezone: true }),
    placedAt: timestamp('placed_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('orders_user_idx').on(t.userId, t.createdAt),
    // The office's order list: newest first, by status or payment, and found by email or mobile.
    index('orders_created_idx').on(t.createdAt),
    index('orders_status_created_idx').on(t.status, t.createdAt),
    index('orders_payment_status_created_idx').on(t.paymentStatus, t.createdAt),
    index('orders_email_idx').on(t.email),
    index('orders_mobile_idx').on(t.mobile),
    index('orders_discount_idx').on(t.discountId).where(sql`${t.discountId} is not null`),
    check('orders_discount_within_goods', sql`${t.discount} >= 0 and ${t.discount} <= ${t.subtotal}`),
  ],
)

export const orderLines = pgTable(
  'order_lines',
  {
    id: serial('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    variantId: integer('variant_id').references(() => variants.id, { onDelete: 'set null' }),
    productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
    productSlug: text('product_slug').notNull(),
    name: text('name').notNull(),
    fabricLine: text('fabric_line').notNull(),
    colourName: text('colour_name').notNull(),
    size: text('size').notNull(),
    sizeLabel: text('size_label').notNull(),
    imageSrc: text('image_src').notNull(),
    imageAlt: text('image_alt').notNull(),
    /** The price of one before any discount. */
    unitPrice: integer('unit_price').notNull(),
    quantity: integer('quantity').notNull(),
    /**
     * The whole line's share of the order's discount. The line's rate, taxable value and GST are
     * worked out after it, and what each unit cost follows from it (`unitPrices`, src/lib/discounts.ts).
     */
    discount: integer('discount').notNull().default(0),
    gstRate: integer('gst_rate').notNull(),
    taxable: integer('taxable').notNull(),
    tax: integer('tax').notNull(),
    hsn: text('hsn').notNull(),
    /** Sold as an item that cannot be returned (`products.details.noReturns` when the order was placed). */
    noReturns: boolean('no_returns').notNull().default(false),
  },
  (t) => [
    index('order_lines_order_idx').on(t.orderId),
    check('order_lines_discount_within_line', sql`${t.discount} >= 0 and ${t.discount} <= ${t.unitPrice} * ${t.quantity}`),
  ],
)

export const paymentAttemptStatusEnum = pgEnum('payment_attempt_status', [
  'created',
  'pending',
  'captured',
  'failed',
  'cancelled',
  'expired',
])

export interface PaymentEvent {
  at: string
  type: string
  detail?: string
}

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerRef: text('provider_ref'),
    method: paymentMethodEnum('method').$type<PaymentMethod>().notNull(),
    amount: integer('amount').notNull(),
    status: paymentAttemptStatusEnum('status').notNull().default('created'),
    upiId: text('upi_id'),
    cardLast4: text('card_last4'),
    failureReason: text('failure_reason'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    events: jsonb('events').$type<PaymentEvent[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('payments_order_idx').on(t.orderId),
    // Payments marked refund_due (see REFUND_DUE in src/server/orders.ts), for the office's overview.
    index('payments_events_idx').using('gin', t.events),
  ],
)

export interface TrackingEvent {
  at: string
  label: string
  location?: string
}

export const shipments = pgTable(
  'shipments',
  {
    id: serial('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    carrier: text('carrier').notNull(),
    /** The courier's tracking number; null for the shop's own delivery (src/lib/courier.ts). */
    awb: text('awb'),
    /** The courier's tracking address (Settings, Delivery) as the parcel was dispatched, with {number} in it: used once the courier has been renamed or removed. */
    trackingAddress: text('tracking_address'),
    events: jsonb('events').$type<TrackingEvent[]>().notNull().default([]),
    deliveryCode: text('delivery_code'),
    createdAt: createdAt(),
  },
  // One tracking number belongs to one parcel: two orders can never be sent with the same AWB.
  (t) => [index('shipments_order_idx').on(t.orderId), uniqueIndex('shipments_carrier_awb_unique').on(t.carrier, t.awb)],
)

export const returnStatusEnum = pgEnum('return_status', [
  'requested',
  'pickup_scheduled',
  'picked_up',
  'received',
  'refunded',
  'exchanged',
  'cancelled',
])

export const returns = pgTable(
  'returns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').notNull().unique(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    status: returnStatusEnum('status').notNull().default('requested'),
    resolution: text('resolution').$type<'refund' | 'exchange'>().notNull(),
    refundTo: text('refund_to').$type<'original' | 'credit'>().notNull().default('original'),
    refundAmount: integer('refund_amount').notNull(),
    refundExpectedBy: date('refund_expected_by'),
    refundedAt: timestamp('refunded_at', { withTimezone: true }),
    pickupDate: date('pickup_date'),
    pickupAddress: jsonb('pickup_address').$type<AddressSnapshot>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('returns_order_idx').on(t.orderId), index('returns_status_created_idx').on(t.status, t.createdAt)],
)

export const returnLines = pgTable(
  'return_lines',
  {
    id: serial('id').primaryKey(),
    returnId: uuid('return_id')
      .notNull()
      .references(() => returns.id, { onDelete: 'cascade' }),
    orderLineId: integer('order_line_id')
      .notNull()
      .references(() => orderLines.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull(),
    /** What was paid for these units, after the order's discount: refunded unless they are exchanged. */
    paid: integer('paid').notNull(),
    reason: text('reason').notNull(),
    comment: text('comment'),
    exchangeSize: text('exchange_size'),
  },
  (t) => [index('return_lines_return_idx').on(t.returnId)],
)

/* ───────────────────────── Reviews ───────────────────────── */

export const reviewStatusEnum = pgEnum('review_status', ['pending', 'published', 'rejected'])

/**
 * A customer's review of a product they bought (STITCHFORD.md §7): one for each product and
 * customer, waiting for staff (`pending`) until it is published or not. A change by the customer
 * goes back to `pending`. Staff never change a customer's words. `products.rating_tenths` and
 * `review_count` follow the published ones (src/server/reviews.ts `recountReviews`).
 */
export const reviews = pgTable(
  'reviews',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    /** Removed with the account: the words are the customer's personal data. */
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The delivered line that makes it a verified purchase. */
    orderLineId: integer('order_line_id')
      .notNull()
      .references(() => orderLines.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(),
    title: text('title'),
    body: text('body').notNull(),
    fit: text('fit').$type<Fit>(),
    /** As it is signed: "Meera I.", "Bengaluru", and what was bought, as on the order. */
    name: text('name').notNull(),
    city: text('city').notNull(),
    sizeLabel: text('size_label').notNull(),
    colourName: text('colour_name').notNull(),
    status: reviewStatusEnum('status').notNull().default('pending'),
    /** Why it was not published (src/lib/reviews.ts REJECTION_REASONS). */
    rejection: text('rejection').$type<RejectionReason>(),
    /** When the customer last wrote it: the date shown with it. */
    writtenAt: timestamp('written_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decidedBy: uuid('decided_by').references(() => staff.id),
    /** Moves with every change, so staff never publish words they have not read. */
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('reviews_product_user_idx').on(t.productId, t.userId),
    // The product page's newest first, and the office's queue.
    index('reviews_product_idx').on(t.productId, t.status, t.writtenAt),
    index('reviews_status_idx').on(t.status, t.writtenAt),
    index('reviews_order_line_idx').on(t.orderLineId),
    check('reviews_rating', sql`${t.rating} between 1 and 5`),
    check('reviews_fit', sql`${t.fit} in ('small', 'true', 'large')`),
    check('reviews_rejected_with_reason', sql`(${t.status} = 'rejected') = (${t.rejection} is not null)`),
  ],
)

/* ───────────────────────── Messages and newsletter ───────────────────────── */

export const messageChannelEnum = pgEnum('message_channel', ['sms', 'whatsapp', 'email'])

/**
 * Every customer message is written here first, then sent (src/server/send-messages.ts). Where it stands
 * follows from its dates (`messageState`, src/lib/admin-messages.ts): sent; failed, when the service
 * refused it or a day went by; waiting, while `next_attempt_at` says when to try next; or not sent, when
 * no service carried its channel as it was written, and then only staff send it.
 */
export const outbox = pgTable(
  'outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channel: messageChannelEnum('channel').notNull(),
    recipient: text('recipient').notNull(),
    template: text('template').notNull(),
    subject: text('subject'),
    body: text('body').notNull(),
    createdAt: createdAt(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    failedAt: timestamp('failed_at', { withTimezone: true }),
    /** When to try next. Without one, and neither sent nor failed: written while no service carried its channel. */
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
    /** Someone is sending it, and has until then: nobody else sends it meanwhile. */
    claimedUntil: timestamp('claimed_until', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    /** Why the last try did not succeed (`MESSAGE_PROBLEMS`), and what the service answered. */
    problem: text('problem').$type<MessageProblem>(),
    problemDetail: text('problem_detail'),
    /** What the service knows the message by: kept while it may have taken it, renewed once it has refused it. */
    sendKey: uuid('send_key').notNull().defaultRandom(),
    /** The service's reference for the message it took. */
    providerRef: text('provider_ref'),
  },
  (t) => [
    index('outbox_recipient_idx').on(t.recipient, t.createdAt),
    index('outbox_created_idx').on(t.createdAt),
    index('outbox_due_idx').on(t.nextAttemptAt).where(sql`${t.nextAttemptAt} is not null`),
    check('outbox_one_end', sql`${t.sentAt} is null or ${t.failedAt} is null`),
    check('outbox_ended_not_due', sql`${t.nextAttemptAt} is null or (${t.sentAt} is null and ${t.failedAt} is null)`),
  ],
)

export const newsletterSubscribers = pgTable(
  'newsletter_subscribers',
  {
    email: text('email').primaryKey(),
    consentAt: timestamp('consent_at', { withTimezone: true }).notNull().defaultNow(),
    source: text('source').notNull(),
    unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
  },
  // Shop, Newsletter lists them newest first and by the day they signed up.
  (t) => [index('newsletter_subscribers_consent_idx').on(t.consentAt)],
)

/* ───────────────────────── Rate limits ───────────────────────── */

/**
 * One row per attempt at something limited (sign-in codes, passwords, order tracking, Notify me,
 * the newsletter, search), so the limits hold across server instances and restarts. `key` is an
 * HMAC of what is counted (a mobile number, an email address, a session, a network address),
 * never the value itself. Rows older than a day are deleted by the scheduled job.
 */
export const rateLimitHits = pgTable(
  'rate_limit_hits',
  {
    id: serial('id').primaryKey(),
    bucket: text('bucket').notNull(),
    key: text('key').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('rate_limit_hits_bucket_key_at').on(t.bucket, t.key, t.at)],
)

/* ───────────────────────── The office: staff, audit, stock, notes, refunds ───────────────────────── */

/*
 * Staff and customers are separate identities: their own table, sessions and cookie. A customer
 * session never grants the office, and a staff session never signs anyone in to the shop. See
 * src/server/admin/README.md for the functions that read and write these tables.
 */

export const staffRoleEnum = pgEnum('staff_role', ['owner', 'manager', 'assistant'])

export const staff = pgTable(
  'staff',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Stored in lower case. */
    email: text('email').notNull().unique(),
    name: text('name').notNull(),
    role: staffRoleEnum('role').notNull(),
    /** scrypt, in the format of hashPassword() in src/server/auth.ts. */
    passwordHash: text('password_hash').notNull(),
    /** Deactivated staff cannot sign in, and their sessions stop working at once. Staff are never deleted: the audit log names them. */
    active: boolean('active').notNull().default(true),
    /** Set when an owner gives a temporary password; the staff member is asked to choose their own after signing in. */
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    lastSignInAt: timestamp('last_sign_in_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check('staff_email_lower_case', sql`${t.email} = lower(${t.email})`)],
)

export const staffSessions = pgTable(
  'staff_sessions',
  {
    /** SHA-256 of the cookie token; the token itself is never stored. */
    id: text('id').primaryKey(),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    /** Twelve hours after the last request (sliding), and never more than seven days after signing in. */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    userAgent: text('user_agent'),
  },
  (t) => [index('staff_sessions_staff_idx').on(t.staffId), index('staff_sessions_expires_idx').on(t.expiresAt)],
)

/**
 * What an audit entry is about. `document`, `page`, `story` and `media` are the site's words and
 * photographs (src/server/admin/site); `category`, `fabric` and `subscriber` are for the catalogue
 * lists and the newsletter (their entity ids: the category's id, the fabric's slug, the subscriber's id);
 * `discount` for codes and offers (the discount's id); `review` for customers' reviews (the review's id).
 */
export type AuditEntity =
  | 'order'
  | 'return'
  | 'message'
  | 'product'
  | 'variant'
  | 'staff'
  | 'refund'
  | 'document'
  | 'page'
  | 'story'
  | 'media'
  | 'category'
  | 'fabric'
  | 'discount'
  | 'review'
  | 'subscriber'
  /** The shop as a whole: which sides are open (entity id `settings.sides`, spec/SIDES.md §20.6). */
  | 'site'

/** The audit log: one row for every change made in the office, written in the same transaction as the change. */
export const staffActions = pgTable(
  'staff_actions',
  {
    id: serial('id').primaryKey(),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id),
    /** "order.shipped", "stock.adjusted", "staff.role_changed"… */
    action: text('action').notNull(),
    entity: text('entity').$type<AuditEntity>().notNull(),
    /** The order or return number, product slug or id, variant id or staff id, as text. */
    entityId: text('entity_id').notNull(),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index('staff_actions_entity_idx').on(t.entity, t.entityId, t.createdAt),
    index('staff_actions_staff_idx').on(t.staffId, t.createdAt),
    index('staff_actions_created_idx').on(t.createdAt),
  ],
)

/**
 * Why a size's stock changed. `order` is a sale (taken when the order is placed), `order_cancelled`
 * and `order_expired` put an unpaid or cancelled order's pieces back, `returned` a returned piece
 * restocked, `exchange` the new size sent out for an exchange; the rest are staff adjustments.
 */
export const stockReasonEnum = pgEnum('stock_reason', [
  'received',
  'correction',
  'damaged',
  'given_out',
  'returned',
  'exchange',
  'order',
  'order_cancelled',
  'order_expired',
])
export type StockReason = (typeof stockReasonEnum.enumValues)[number]

/** Every change to a variant's stock, with the stock after it, so the history adds up. */
export const stockMovements = pgTable(
  'stock_movements',
  {
    id: serial('id').primaryKey(),
    variantId: integer('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    delta: integer('delta').notNull(),
    /** The variant's stock once this movement was applied. */
    stockAfter: integer('stock_after').notNull(),
    reason: stockReasonEnum('reason').notNull(),
    staffId: uuid('staff_id').references(() => staff.id, { onDelete: 'set null' }),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    returnId: uuid('return_id').references(() => returns.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    index('stock_movements_variant_idx').on(t.variantId, t.createdAt),
    index('stock_movements_order_idx').on(t.orderId),
    index('stock_movements_return_idx').on(t.returnId),
    index('stock_movements_created_idx').on(t.createdAt),
    check('stock_movements_delta_not_zero', sql`${t.delta} <> 0`),
  ],
)

/** Internal notes on an order. Never shown to customers. */
export const orderNotes = pgTable(
  'order_notes',
  {
    id: serial('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('order_notes_order_idx').on(t.orderId, t.createdAt)],
)

export const refundMethodEnum = pgEnum('refund_method', ['original', 'upi', 'bank'])
export const refundStatusEnum = pgEnum('refund_status', ['pending', 'processed'])

/** Where a refund is paid when it cannot go back the way the customer paid (cash on delivery). */
export type RefundPayee = { kind: 'upi'; upiId: string } | { kind: 'bank'; accountName: string; accountNumber: string; ifsc: string }

/**
 * Money given back. Recorded against the order's stored amounts, never recomputed: the refunds of
 * an order never add up to more than was paid. `paymentId` is the payment refunded (a payment
 * marked refund_due is settled by a refund recorded against it); `returnId` when it refunds a return.
 */
export const refunds = pgTable(
  'refunds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    returnId: uuid('return_id').references(() => returns.id, { onDelete: 'set null' }),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    /** Paise. */
    amount: integer('amount').notNull(),
    method: refundMethodEnum('method').notNull(),
    /** For `upi` and `bank`: where the money goes. */
    payee: jsonb('payee').$type<RefundPayee>(),
    reason: text('reason').notNull(),
    status: refundStatusEnum('status').notNull().default('pending'),
    /** The payment provider's or bank's reference once processed. */
    providerRef: text('provider_ref'),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id),
    createdAt: createdAt(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (t) => [
    index('refunds_order_idx').on(t.orderId),
    index('refunds_return_idx').on(t.returnId),
    index('refunds_payment_idx').on(t.paymentId),
    index('refunds_status_created_idx').on(t.status, t.createdAt),
    check('refunds_amount_positive', sql`${t.amount} > 0`),
  ],
)

/* ───────────────────────── The site: settings, written pages, journal, photographs ───────────────────────── */

/*
 * Everything customers read that is not the catalogue: store settings, menus, the home pages, the
 * collection words, the size charts, the written pages and the journal. Each stored value is
 * validated by its zod schema (src/lib/site) when it is read, and a value that fails falls back to
 * the starting content (src/server/site/starting-content.ts), so bad data never breaks the shop.
 * See src/server/site/README.md.
 *
 * Every write moves `version` on by one; an office form carries the version it was opened at and a
 * save over a newer version is refused. `content_revisions` keeps every version saved.
 */

export const contentStateEnum = pgEnum('content_state', ['draft', 'published'])
export const contentSectionEnum = pgEnum('content_section', ['help', 'legal', 'house'])
export const revisionKindEnum = pgEnum('revision_kind', ['document', 'page', 'story'])

/**
 * One document per key: `settings.store`, `settings.announcement`, `home.women`, `collections`,
 * `size-charts`… (DOCUMENT_KEYS in src/lib/site/documents.ts). Settings publish on save (`draft`
 * stays null); the home pages, collection words and journal index keep a draft until it is published.
 */
export const siteDocuments = pgTable('site_documents', {
  key: text('key').primaryKey(),
  /** What the shop shows; null until first published. */
  published: jsonb('published').$type<unknown>(),
  /** Changes saved but not yet on the shop. */
  draft: jsonb('draft').$type<unknown>(),
  version: integer('version').notNull().default(1),
  /** The last save of any kind (draft, publish, discard, restore), and who made it. */
  updatedAt: updatedAt(),
  updatedBy: uuid('updated_by').references(() => staff.id),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  publishedBy: uuid('published_by').references(() => staff.id),
})

/**
 * The help, legal and house pages (/help/delivery, /legal/terms, /about/<slug>, and the fixed
 * pages /about and /credits). `href` is the page's address and never
 * changes; `status` is whether it is on the shop (`published`) or not yet, or no longer (`draft`).
 */
export const contentPages = pgTable(
  'content_pages',
  {
    id: serial('id').primaryKey(),
    href: text('href').notNull().unique(),
    section: contentSectionEnum('section').notNull(),
    slug: text('slug').notNull(),
    /** /about and /credits: editable, never removed or moved. */
    fixed: boolean('fixed').notNull().default(false),
    sort: integer('sort').notNull().default(0),
    published: jsonb('published').$type<unknown>(),
    draft: jsonb('draft').$type<unknown>(),
    status: contentStateEnum('status').notNull().default('draft'),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    createdBy: uuid('created_by').references(() => staff.id),
    updatedAt: updatedAt(),
    updatedBy: uuid('updated_by').references(() => staff.id),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedBy: uuid('published_by').references(() => staff.id),
  },
  (t) => [index('content_pages_section_idx').on(t.section, t.status, t.sort)],
)

/** Journal stories (/journal/<slug>), with the same draft, published and version pattern as pages. */
export const journalStories = pgTable(
  'journal_stories',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    published: jsonb('published').$type<unknown>(),
    draft: jsonb('draft').$type<unknown>(),
    status: contentStateEnum('status').notNull().default('draft'),
    version: integer('version').notNull().default(1),
    /** The story's date (newest first on the journal), kept from the version last saved. */
    storyDate: date('story_date').notNull(),
    createdAt: createdAt(),
    createdBy: uuid('created_by').references(() => staff.id),
    updatedAt: updatedAt(),
    updatedBy: uuid('updated_by').references(() => staff.id),
    /** When the story was first published. */
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedBy: uuid('published_by').references(() => staff.id),
  },
  (t) => [index('journal_stories_status_date_idx').on(t.status, t.storyDate)],
)

/**
 * Every version saved of a document, page or story (`ref` is the document's key, or the page's or
 * story's id), newest last. Restoring a version saves it again as a new version.
 */
export const contentRevisions = pgTable(
  'content_revisions',
  {
    id: serial('id').primaryKey(),
    kind: revisionKindEnum('kind').notNull(),
    ref: text('ref').notNull(),
    version: integer('version').notNull(),
    snapshot: jsonb('snapshot').$type<unknown>().notNull(),
    state: contentStateEnum('state').notNull(),
    /** Null for the starting content, loaded by a script. */
    staffId: uuid('staff_id').references(() => staff.id),
    createdAt: createdAt(),
    /** "Starting content", "Restored from the version of 29 October, 3:40 pm". */
    note: text('note'),
  },
  (t) => [index('content_revisions_ref_idx').on(t.kind, t.ref, t.createdAt)],
)

/**
 * Editorial photographs uploaded in the office (the built-in ones are in src/data/images.json).
 * Stored through src/server/storage as 2,000 px-wide JPEGs; `url` is what pages show.
 */
export const media = pgTable(
  'media',
  {
    id: serial('id').primaryKey(),
    /** The storage key ("site/2026/0b0f….jpg"). */
    key: text('key').notNull().unique(),
    url: text('url').notNull().unique(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    bytes: integer('bytes').notNull(),
    /** A name staff search by ("Oxford shirt cuff, October"). */
    name: text('name').notNull(),
    /** The description offered when the photograph is chosen; each use keeps its own. */
    alt: text('alt').notNull(),
    /** Who took it, for the credits page ("Photograph by …"). */
    credit: text('credit'),
    uploadedBy: uuid('uploaded_by').references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('media_created_idx').on(t.createdAt)],
)
