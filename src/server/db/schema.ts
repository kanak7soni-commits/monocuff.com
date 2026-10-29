/**
 * Database schema. All money columns are integer paise. Timestamps are stored with time zone
 * and presented in IST. Order and return lines keep a snapshot of what was sold, so later
 * catalogue edits never change an order's history.
 */

import { sql } from 'drizzle-orm'
import {
  boolean,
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
import type { GstRule } from '@/lib/gst'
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
  usedFor: text('used_for').notNull(),
  sort: integer('sort').notNull().default(0),
})

export interface CareInstruction {
  /** ISO 3758 symbol key, drawn by the CareSymbol component. */
  symbol: 'dry-clean' | 'do-not-wash' | 'do-not-bleach' | 'iron-low' | 'do-not-tumble' | 'hand-wash' | 'iron-medium'
  label: string
}

export interface ProductDetails {
  composition: string
  /** The outer fabric in full, for "Fabric & care": "100% virgin wool, double-faced, from Biella, Italy, 620 g per metre". */
  outer?: string
  lining?: string
  care: CareInstruction[]
  /** How to look after it between cleans ("Brush after wearing…"). */
  careNote?: string
  countryOfOrigin: string
  /** For imported goods (Legal Metrology): "September 2026". */
  importMonth?: string
  styleCode: string
  /** Under the size buttons and in "Size & fit": "Relaxed fit. Take your usual size, or size down for a closer fit." */
  fit?: string
  /** The size guide's note on ease: "The coat has about 30 cm of room at the chest in every size, so it fits over knitwear." */
  guideNote?: string
  /** Paragraphs for the Description accordion. */
  description: string[]
  /** The points listed under the description ("Relaxed fit with a dropped shoulder"). */
  features?: string[]
  /** Short "how it is made" lines. */
  making?: string[]
  /** `note` says where the piece falls on the model ("The coat falls to her lower calf, about 30 cm below the knee."). */
  model?: { heightCm: number; size: string; note?: string }
  /** Garment measurements in cm, by size, for the size guide. */
  measurements?: { label: string; point: string; bySize: Record<string, number> }[]
  /** "Complete the look": slugs of pieces chosen to wear with this one, in order. */
  completeTheLook?: string[]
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
    price: integer('price').notNull(),
    /** Original price when the item is on sale. */
    compareAtPrice: integer('compare_at_price'),
    gstRule: jsonb('gst_rule').$type<GstRule>().notNull(),
    hsn: text('hsn').notNull(),
    sizeSystem: text('size_system').$type<SizeSystem>().notNull(),
    summary: text('summary').notNull(),
    details: jsonb('details').$type<ProductDetails>().notNull(),
    /** One woven label at most on cards: "New season", "Hand-finished". Stock labels are derived. */
    label: text('label'),
    isNew: boolean('is_new').notNull().default(false),
    status: productStatusEnum('status').notNull().default('active'),
    rating: integer('rating_tenths'),
    reviewCount: integer('review_count').notNull().default(0),
    sort: integer('sort').notNull().default(0),
    search: tsvector('search').generatedAlwaysAs(
      sql`to_tsvector('english', coalesce(name,'') || ' ' || coalesce(fabric_line,'') || ' ' || coalesce(summary,''))`,
    ),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('products_search_idx').using('gin', t.search), index('products_category_idx').on(t.categoryId)],
)

export const productColours = pgTable('product_colours', {
  id: serial('id').primaryKey(),
  productId: integer('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  hex: text('hex').notNull(),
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
    sort: integer('sort').notNull().default(0),
  },
  (t) => [uniqueIndex('variants_product_colour_size').on(t.productId, t.colourId, t.size)],
)

/* ───────────────────────── Customers and sessions ───────────────────────── */

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** E.164, for example +919820041873. */
  mobile: text('mobile').unique(),
  email: text('email').unique(),
  name: text('name'),
  passwordHash: text('password_hash'),
  marketingEmailConsentAt: timestamp('marketing_email_consent_at', { withTimezone: true }),
  marketingWhatsappConsentAt: timestamp('marketing_whatsapp_consent_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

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
    mobile: text('mobile').notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('otp_mobile_idx').on(t.mobile, t.createdAt)],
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

/* ───────────────────────── Bag and wishlist ───────────────────────── */

export const carts = pgTable('carts', {
  id: uuid('id').primaryKey().defaultRandom(),
  sessionId: text('session_id')
    .unique()
    .references(() => sessions.id, { onDelete: 'set null' }),
  userId: uuid('user_id')
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  giftWrap: boolean('gift_wrap').notNull().default(false),
  giftNote: text('gift_note'),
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

export const notifyRequests = pgTable('notify_requests', {
  id: serial('id').primaryKey(),
  variantId: integer('variant_id')
    .notNull()
    .references(() => variants.id, { onDelete: 'cascade' }),
  contact: text('contact').notNull(),
  createdAt: createdAt(),
  notifiedAt: timestamp('notified_at', { withTimezone: true }),
})

/* ───────────────────────── Orders, payments, delivery, returns ───────────────────────── */

/** Order numbers read TN-0419, TN-0420… (the seeded history ends at TN-0418). */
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
    paymentMethod: paymentMethodEnum('payment_method'),
    deliveryMethod: deliveryMethodEnum('delivery_method').notNull(),
    deliveryFee: integer('delivery_fee').notNull(),
    subtotal: integer('subtotal').notNull(),
    taxTotal: integer('tax_total').notNull(),
    cgst: integer('cgst').notNull().default(0),
    sgst: integer('sgst').notNull().default(0),
    igst: integer('igst').notNull().default(0),
    total: integer('total').notNull(),
    placeOfSupply: text('place_of_supply').notNull(),
    shippingAddress: jsonb('shipping_address').$type<AddressSnapshot>().notNull(),
    billingAddress: jsonb('billing_address').$type<AddressSnapshot>(),
    gstin: text('gstin'),
    giftWrap: boolean('gift_wrap').notNull().default(false),
    giftNote: text('gift_note'),
    whatsappUpdates: boolean('whatsapp_updates').notNull().default(false),
    estimatedDelivery: date('estimated_delivery').notNull(),
    /** Stock is held until this time while the payment is open. */
    paymentDueBy: timestamp('payment_due_by', { withTimezone: true }),
    placedAt: timestamp('placed_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('orders_user_idx').on(t.userId, t.createdAt)],
)

export const orderLines = pgTable('order_lines', {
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
  unitPrice: integer('unit_price').notNull(),
  quantity: integer('quantity').notNull(),
  gstRate: integer('gst_rate').notNull(),
  taxable: integer('taxable').notNull(),
  tax: integer('tax').notNull(),
  hsn: text('hsn').notNull(),
})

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
    method: paymentMethodEnum('method').notNull(),
    amount: integer('amount').notNull(),
    status: paymentAttemptStatusEnum('status').notNull().default('created'),
    upiId: text('upi_id'),
    emiMonths: integer('emi_months'),
    emiBank: text('emi_bank'),
    cardLast4: text('card_last4'),
    failureReason: text('failure_reason'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    events: jsonb('events').$type<PaymentEvent[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('payments_order_idx').on(t.orderId)],
)

export interface TrackingEvent {
  at: string
  label: string
  location?: string
}

export const shipments = pgTable('shipments', {
  id: serial('id').primaryKey(),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  carrier: text('carrier').notNull(),
  awb: text('awb').notNull(),
  events: jsonb('events').$type<TrackingEvent[]>().notNull().default([]),
  deliveryCode: text('delivery_code'),
  createdAt: createdAt(),
})

export const returnStatusEnum = pgEnum('return_status', [
  'requested',
  'pickup_scheduled',
  'picked_up',
  'received',
  'refunded',
  'exchanged',
  'cancelled',
])

export const returns = pgTable('returns', {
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
})

export const returnLines = pgTable('return_lines', {
  id: serial('id').primaryKey(),
  returnId: uuid('return_id')
    .notNull()
    .references(() => returns.id, { onDelete: 'cascade' }),
  orderLineId: integer('order_line_id')
    .notNull()
    .references(() => orderLines.id, { onDelete: 'cascade' }),
  quantity: integer('quantity').notNull(),
  reason: text('reason').notNull(),
  comment: text('comment'),
  exchangeSize: text('exchange_size'),
})

/* ───────────────────────── Messages and newsletter ───────────────────────── */

export const messageChannelEnum = pgEnum('message_channel', ['sms', 'whatsapp', 'email'])

/** Every customer message is written here first; a sender delivers it (or, in test mode, nothing does). */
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
  },
  (t) => [index('outbox_recipient_idx').on(t.recipient, t.createdAt)],
)

export const newsletterSubscribers = pgTable('newsletter_subscribers', {
  email: text('email').primaryKey(),
  consentAt: timestamp('consent_at', { withTimezone: true }).notNull().defaultNow(),
  source: text('source').notNull(),
  unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
})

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
