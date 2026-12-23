/**
 * Find a setting: the office's screens, their parts and their fields, with the other words an owner
 * may use for them, so that "free delivery" leads to the field that sets it. The names are the ones on the
 * screens; each place is an address that GoToPart opens at the part (src/ui/admin/GoToPart).
 *
 * A new screen appears by itself (ADMIN_SECTIONS); a new part or field of a screen is added to PARTS
 * below. tests/unit/office-finder.test.ts proves that every place exists and that no part of a
 * Settings screen is missing. Pure: the office's header hands the places of the staff member's role to the
 * dialog.
 */

import { ADMIN_GROUPS, ADMIN_SECTIONS, can, permissionForPath, type AdminSectionKey, type StaffRole } from '@/server/admin/permissions'

/** A field: its path in the settings document ("invoice.prefix"), its label, and the owner's other words for it. */
type FieldPlace = readonly [name: string, label: string, words?: string]

interface Part {
  /** The id of the part on its screen; none for a page of its own (`path`). */
  id?: string
  title: string
  words?: string
  /** A page inside the section, when the part is not on the section's own. */
  path?: string
  fields?: readonly FieldPlace[]
}

/** Other words for a whole screen, beside its name and its description. */
const SCREEN_WORDS: Partial<Record<AdminSectionKey, string>> = {
  overview: 'dashboard start today',
  orders: 'parcels pack dispatch invoice packing slip label',
  returns: 'refund exchange pickup send back',
  customers: 'people clients buyers accounts',
  complaints: 'grievance problem',
  discounts: 'coupon promo voucher code offer sale promotion',
  sales: 'revenue turnover takings report best sellers earnings',
  newsletter: 'subscribers mailing list email marketing',
  messages: 'emails sms whatsapp notifications sent',
  products:
    'shirts items catalogue price sale prices google seo search engine browser title description badge bestseller new season composition fabric details care instructions washing symbols country of origin made in india technical drawing measurements fit complete the look you may also like',
  stock: 'inventory quantity count sizes sold out',
  reviews: 'ratings stars feedback',
  categories: 'collections types of shirt visibility t-shirts product type',
  fabrics: 'cotton linen materials google seo search engine title description',
  'size-guide': 'size chart measurements chest collar fit recommended size finder',
  'site-home': 'homepage front page banner hero',
  'site-collections': 'category page listing sale new in google seo search engine browser title description',
  'site-fabrics': 'materials',
  'site-pages': 'about help faq terms privacy legal landing festival campaign google seo search engine browser title description',
  'site-journal': 'blog stories articles google seo search engine browser title description',
  'site-menus': 'navigation links header',
  'site-announcement': 'banner bar notice top offer strip',
  'site-wording': 'text messages words 404 button label add to bag',
  'site-photographs': 'images pictures library upload',
  'site-addresses': 'redirect url link moved',
  'settings-status': 'open close closed closing schedule holiday maintenance pause stop orders launch opening soon coming',
  'settings-store': 'brand identity seo google',
  'settings-contact': 'company address business phone tax',
  'settings-policies': 'rules fees returns payment terms',
  'settings-delivery': 'shipping dispatch courier dates',
  'settings-appearance': 'theme design look style',
  'settings-notices': 'alerts notify me new order email',
  staff: 'users team employees accounts access permissions password roles manager assistant',
  history: 'log changes who changed audit',
}

const PARTS: Partial<Record<AdminSectionKey, readonly Part[]>> = {
  orders: [
    { path: '/admin/orders/cash', title: 'Cash with the courier', words: 'cash on delivery cod remittance payment paid to the shop' },
    { path: '/admin/orders/new', title: 'New order', words: 'take telephone phone add create' },
    { path: '/admin/orders/gst', title: 'GST for a month', words: 'tax report accountant gstr filing hsn' },
  ],
  products: [
    { path: '/admin/products/new', title: 'Add product', words: 'new shirt create item' },
    { path: '/admin/products/price', title: 'Change price', words: 'raise lower increase decrease several prices together percentage' },
    { path: '/admin/products/spreadsheet', title: 'Prices and stock from a spreadsheet', words: 'change several prices together excel csv upload bulk' },
  ],
  messages: [
    { path: '/admin/messages/wording', title: 'Message wording', words: 'edit email text sms order confirmation switch off' },
    { path: '/admin/messages/wording/sender', title: 'Sender and closing words', words: 'from name reply address sign off footer signature' },
    { path: '/admin/messages/providers', title: 'Providers', words: 'connect email service smtp test' },
  ],
  'site-home': [
    { id: 'home-photograph', title: 'Main photograph', words: 'hero banner picture image cover shop the look' },
    { id: 'home-headline', title: 'Headline and paragraph', words: 'title slogan intro text button' },
    { id: 'home-new-in', title: 'New in', words: 'latest arrivals new products' },
    { id: 'home-sections', title: 'Sections', words: 'order arrange add remove services shop by category fabric journal products why choose us' },
    { id: 'home-search', title: 'Search engine listing', words: 'google title description seo' },
  ],
  'site-collections': [
    { path: '/admin/site/collections/shared', title: 'Filters and empty collections', words: 'filter size colour fit no products message sold out items last end order' },
  ],
  'site-journal': [{ path: '/admin/site/journal/intro', title: 'Journal page', words: 'hide show journal blog introduction story categories' }],
  'site-menus': [
    { id: 'menus-nav', title: 'Navigation', words: 'main menu header links number of items sale link' },
    { id: 'menus-phone', title: 'Phone menu', words: 'mobile navigation' },
    { id: 'menus-search', title: 'Popular searches', words: 'suggestions' },
    { id: 'menus-social', title: 'Social media', words: 'pages instagram facebook youtube' },
    { id: 'menus-footer', title: 'Footer', words: 'newsletter columns payment methods cards accepted visa mastercard rupay amex bottom of the page links' },
  ],
  'site-announcement': [
    { id: 'announcement-usual', title: 'Usual announcement', words: 'banner bar text words message short phones link' },
    { id: 'announcement-certain-days', title: 'Show an announcement for certain days', words: 'dates schedule start end first last day festival sale' },
    { id: 'announcement-checkout', title: 'Show at checkout', words: 'announcement bar' },
  ],
  'site-wording': [
    { id: 'wording-notFound', title: 'Page not found', words: '404' },
    { id: 'wording-bag', title: 'Empty bag', words: 'cart' },
    { id: 'wording-wishlist', title: 'Empty wishlist' },
    { id: 'wording-search', title: 'Search without results', words: 'nothing found' },
    { id: 'wording-error', title: 'Error page' },
    { id: 'wording-signIn', title: 'Sign in', words: 'login account' },
    { id: 'wording-order', title: 'Order confirmation', words: 'thank you page what happens next heading steps save your details create an account after checkout' },
    { id: 'wording-track', title: 'Track an order', words: 'tracking page introduction have an account cannot find your order number help' },
  ],
  'settings-store': [
    {
      id: 'store-name',
      title: 'Name',
      words: 'store name',
      fields: [
        ['name', 'Store name', 'shop brand rename'],
        ['wordmark', 'Wordmark', 'logo header letters'],
        ['officeName', 'Office name', 'admin panel'],
      ],
    },
    { id: 'store-logo', title: 'Logo', words: 'brand picture upload dark backgrounds footer' },
    { id: 'store-icon', title: 'Icon', words: 'favicon browser tab app' },
    {
      id: 'store-search',
      title: 'Home page in search results',
      words: 'google seo',
      fields: [
        ['titleLine', 'Title after the store name', 'google seo meta'],
        ['description', 'Description', 'google seo meta'],
      ],
    },
    { id: 'store-share', title: 'Picture for shared links', words: 'whatsapp facebook preview image social' },
    {
      id: 'store-verification',
      title: 'Google and Meta',
      words: 'verify search console facebook',
      fields: [
        ['verification.google', 'Google verification code', 'search console'],
        ['verification.meta', 'Meta verification code', 'facebook instagram domain'],
      ],
    },
    { id: 'store-season', title: 'Season', words: 'summer winter festive' },
  ],
  'settings-contact': [
    {
      id: 'contact-services',
      title: 'Customer care',
      words: 'support contact',
      fields: [
        ['clientServices.phone', 'Telephone', 'phone mobile number call'],
        ['clientServices.email', 'Email address', 'mail'],
        ['clientServices.hours', 'Opening hours', 'timings working hours'],
      ],
    },
    { id: 'contact-whatsapp', title: 'WhatsApp', words: 'chat number' },
    {
      id: 'contact-legal',
      title: 'Company',
      words: 'business legal details',
      fields: [
        ['legalName', 'Legal name', 'registered company business name'],
        ['registeredOffice', 'Registered office', 'company address'],
        ['gstin', 'GSTIN', 'gst tax registration number'],
        ['cin', 'CIN', 'corporate identity number'],
        ['upiPayee', 'UPI ID for payments', 'vpa qr code gpay phonepe'],
      ],
    },
    {
      id: 'contact-parcels',
      title: 'Parcels and returns',
      words: 'warehouse sender label',
      fields: [
        ['parcels.address', 'Address for parcels and returns', 'return address warehouse sender label'],
        ['parcels.phone', 'Telephone at this address', 'courier phone mobile number'],
      ],
    },
    {
      id: 'contact-maker',
      title: 'Manufacturer',
      words: 'maker packer made by',
      fields: [
        ['maker.name', 'Manufacturer or packer'],
        ['maker.address', 'Manufacturer’s address'],
      ],
    },
    { id: 'next-invoice-number', title: 'Next invoice number', words: 'bill series start from continue' },
    {
      id: 'contact-invoice',
      title: 'Invoices and packing slips',
      words: 'bill gst',
      fields: [
        ['invoice.prefix', 'Invoice number prefix', 'bill letters series'],
        ['invoice.pan', 'PAN', 'permanent account number income tax'],
        ['invoice.signatory', 'Authorised signatory', 'signature signed'],
        ['invoice.note', 'Note on invoices', 'thank you foot'],
        ['packingNote', 'Note on packing slips', 'thank you message parcel paper'],
      ],
    },
    { id: 'contact-gst', title: 'GST on clothing', words: 'tax rate percent slab hsn' },
    {
      id: 'contact-grievance',
      title: 'Grievance Officer',
      words: 'complaints law nodal',
      fields: [
        ['grievanceOfficer.name', 'Name'],
        ['grievanceOfficer.email', 'Email address'],
        ['grievanceOfficer.phone', 'Telephone', 'phone'],
      ],
    },
  ],
  'settings-policies': [
    {
      id: 'policies-returns',
      title: 'Returns and refunds',
      words: 'return policy',
      fields: [
        ['returnDays', 'Days to return', 'return window period policy'],
        ['returnsBy', 'How items are returned', 'doorstep pickup courier self ship send back collection'],
        ['firstPickupDay', 'First pickup day', 'return collection date earliest'],
        ['returnFee', 'Return fee', 'charge pickup reverse'],
        ['packing', 'Packing instructions', 'return tags bag label parcel'],
        ['exchangesOn', 'Exchanges', 'change size swap'],
        ['exchangeHandover', 'Delivery of the new size', 'exchange courier'],
        ['saleReturns', 'Returns of Sale items', 'final sale non returnable discount'],
        ['promises.returnCheckDays', 'Days to check a return', 'inspection quality'],
        ['promises.refundWindow', 'Refund time to cards and banks', 'money back days'],
        ['promises.fastRefundWindow', 'Refund time to UPI', 'money back days'],
        ['promises.pickupHours', 'Pickup hours', 'return collection time'],
        ['promises.selfShipCap', 'Courier charge reimbursed', 'self ship send back'],
        ['promises.damageReportHours', 'Hours to report damage', 'broken wrong item'],
        ['promises.faultMonths', 'Months defects are covered', 'guarantee warranty'],
      ],
    },
    {
      id: 'policies-sale',
      title: 'Sale prices',
      words: 'was price reduction',
      fields: [['percentOffShown', 'Percentage off beside sale prices', 'discount per cent badge']],
    },
    {
      id: 'policies-delivery',
      title: 'Delivery fees',
      words: 'shipping charge cost',
      fields: [
        ['freeDeliveryFrom', 'Free standard delivery from', 'free shipping minimum order threshold charge fee'],
        ['standardFee', 'Standard delivery fee', 'shipping charge cost'],
        ['remoteFee', 'Fee for remote areas', 'shipping charge delivery'],
        ['expressOn', 'Express delivery', 'next day fast shipping'],
        ['expressFee', 'Express delivery fee', 'next day shipping charge'],
        ['expressFreeFrom', 'Free express delivery from', 'free shipping next day'],
        ['expressCutoffHour', 'Express cut-off time', 'order before same day'],
        ['promises.deliveryAttempts', 'Delivery attempts', 'courier tries failed'],
      ],
    },
    {
      id: 'policies-paying',
      title: 'Payment',
      words: 'payment methods cards upi net banking wallet razorpay cash on delivery',
      fields: [
        ['upiMaxPerTransaction', 'Maximum UPI payment', 'limit'],
        ['holdMinutes', 'Time to pay online', 'minutes unpaid expire'],
      ],
    },
    {
      id: 'policies-cod',
      title: 'Cash on delivery',
      words: 'cod pay at the door',
      fields: [
        ['codMinOrder', 'Minimum cash on delivery order', 'cod limit'],
        ['codMaxOrder', 'Maximum cash on delivery order', 'cod limit'],
        ['codFee', 'Cash on delivery fee', 'cod charge'],
        ['codExcludedPins', 'PIN codes without cash on delivery', 'cod blocked areas'],
        ['codCheck', 'Confirm before packing', 'cod verify call hold first order'],
      ],
    },
    {
      id: 'policies-orders',
      title: 'Orders and stock',
      words: 'limits',
      fields: [
        ['maxPerItem', 'Maximum quantity of one item', 'limit per customer'],
        ['maxItems', 'Maximum items in an order', 'limit bag'],
        ['minOrder', 'Minimum order value', 'smallest order'],
        ['lowStockShown', 'Low stock for customers', 'only left message urgency'],
        ['lowStockSize', 'Low stock in a size', 'only 2 left'],
        ['lowStockProduct', 'Low stock in a product', 'only left'],
        ['officeLowStock', 'Low stock for staff', 'reorder warning'],
        ['notifyOn', 'Notify me', 'back in stock alert sold out'],
      ],
    },
    { id: 'policies-cancelling', title: 'Cancelling an order', words: 'cancel cancellation customers online' },
    {
      id: 'policies-checkout',
      title: 'Checkout',
      fields: [
        ['guestOn', 'Ordering without an account', 'guest checkout login'],
        ['deliveryNotesOn', 'Delivery instructions', 'note courier'],
        ['gstinOn', 'GSTIN for business invoices', 'company gst b2b input credit'],
        ['newsletterTickOn', 'Newsletter', 'subscribe tick box email marketing consent'],
      ],
    },
    { id: 'policies-reviews', title: 'Customer reviews', words: 'ratings stars' },
    {
      id: 'policies-service',
      title: 'Customer care',
      words: 'reply times',
      fields: [
        ['promises.whatsappReply', 'WhatsApp reply time', 'chat answer'],
        ['promises.emailReply', 'Email reply time', 'answer'],
        ['promises.accessibilityReplyDays', 'Days to reply about accessibility'],
      ],
    },
    { id: 'policies-accounts', title: 'Accounts', words: 'inactive delete privacy years' },
  ],
  'settings-delivery': [
    {
      id: 'delivery-days',
      title: 'Working days',
      fields: [
        ['dispatchDays', 'Orders are dispatched on', 'week sunday saturday open days'],
        ['courierDays', 'The courier delivers and collects on', 'week sunday'],
        ['prepareDays', 'Days to prepare an order', 'handling packing processing time same-day dispatch cut-off'],
        ['holidays', 'Holidays', 'closed days festival diwali vacation leave'],
      ],
    },
    { id: 'delivery-standard', title: 'Standard delivery times', words: 'shipping days estimate how long' },
    { id: 'delivery-express', title: 'Express cities', words: 'next day pin codes metro fast' },
    { id: 'delivery-remote', title: 'Remote areas', words: 'north east pin codes islands ladakh' },
    {
      id: 'delivery-areas',
      title: 'Where the shop does not deliver',
      words: 'pin codes blocked not served',
      fields: [
        ['notServed', 'PIN codes not served', 'block pincode area'],
        ['notServedMessage', 'Message for these PIN codes'],
      ],
    },
    { id: 'delivery-pins', title: 'PIN codes added or corrected', words: 'pincode town state missing wrong' },
    { id: 'delivery-couriers', title: 'Couriers', words: 'delhivery blue dart shiprocket tracking address awb partner' },
    { id: 'delivery-code', title: 'Delivery code', words: 'otp parcel hand over' },
  ],
  'settings-appearance': [
    { id: 'appearance-colours', title: 'Colours', words: 'colors theme background buttons' },
    { id: 'appearance-face', title: 'Heading font', words: 'typeface letters typography' },
    { id: 'appearance-wordmark', title: 'Wordmark', words: 'letter spacing logo' },
  ],
}

/** One place in the office: the dialog's row, and the words it is found by. */
export interface OfficePlace {
  /** "Free standard delivery from" */
  label: string
  /** Where it is: "Settings, Policies, Delivery fees". */
  where: string
  href: string
  /** Everything else it is found by. */
  words: string
}

const groupLabels = new Map<string, string>(ADMIN_GROUPS.map((group) => [group.key, group.label]))

/** Every place, in the order of the navigation, with the screen it belongs to. */
export const OFFICE_PLACES: readonly (OfficePlace & { section: AdminSectionKey })[] = ADMIN_SECTIONS.flatMap((section) => {
  const group = groupLabels.get(section.group)!
  const place = (label: string, where: string, href: string, words = '') => ({ label, where, href, words, section: section.key })
  return [
    place(section.label, group, section.href, SCREEN_WORDS[section.key]),
    ...(PARTS[section.key] ?? []).flatMap((part) => {
      const page = part.path ?? section.href
      const screen = `${group}, ${section.label}`
      return [
        place(part.title, screen, part.id ? `${page}#${part.id}` : page, part.words),
        ...(part.fields ?? []).map(([name, label, words]) => place(label, `${screen}, ${part.title}`, `${page}#setting-${name.replace(/\./g, '-')}`, words)),
      ]
    }),
  ]
})

/** The places a role may open, for the dialog. */
export function placesFor(role: StaffRole): OfficePlace[] {
  return OFFICE_PLACES.flatMap(({ section, ...place }) => {
    const needed = [ADMIN_SECTIONS.find((s) => s.key === section)!.permission, permissionForPath(place.href.split('#')[0]!)]
    return needed.every((permission) => !permission || can(role, permission)) ? [place] : []
  })
}

const MOST = 10
/** Words that say nothing about what is looked for ("the fee for delivery"). */
const FILLERS = new Set(['a', 'an', 'the', 'of', 'for', 'to', 'on', 'in', 'my', 'our', 'and', 'how', 'where', 'change', 'edit', 'set'])

const wordsOf = (text: string) => text.toLowerCase().replace(/[’']/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** "fees" finds "fee", as in the shop's search. */
const stem = (word: string) => (word.length > 3 ? word.replace(/s$/, '') : word)

/**
 * The places that hold every word of a query, best first: a word of the name counts before one of the
 * other words, a whole word before the beginning of one ("cod" is cash on delivery before Delivery
 * code), and where the place is counts last.
 */
export function findPlaces(places: readonly OfficePlace[], query: string): OfficePlace[] {
  const typed = wordsOf(query)
  const meant = typed.filter((word) => !FILLERS.has(word))
  const asked = (meant.length ? meant : typed).map(stem)
  if (!asked.length) return []
  const whole = (text: readonly string[], word: string) => text.some((candidate) => stem(candidate) === word)
  const begins = (text: readonly string[], word: string) => text.some((candidate) => candidate.startsWith(word))
  return places
    .flatMap((place, at) => {
      const label = wordsOf(place.label)
      const other = wordsOf(place.words)
      const where = wordsOf(place.where)
      let score = 0
      for (const word of asked) {
        if (whole(label, word)) continue
        else if (whole(other, word)) score += 1
        else if (begins(label, word)) score += 2
        else if (begins(other, word)) score += 3
        else if (begins(where, word)) score += 4
        else return []
      }
      // "Holidays" for "holiday" before a longer name that holds the word too.
      return [{ place, score: score * 100 + label.length, at }]
    })
    .sort((a, b) => a.score - b.score || a.at - b.at)
    .slice(0, MOST)
    .map(({ place }) => place)
}
