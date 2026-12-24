/**
 * Store configuration. Everything that changes from one store to another lives here or in
 * tokens.css: the name, legal details, contact routes, policies, navigation and copy that
 * appears on every page. Values marked "stand-in" in design/DESIGN.md §16 must be replaced
 * before launch.
 */

export type Side = 'women' | 'men'

export interface NavItem {
  label: string
  href: string
  /** Highlights the item in the sale colour (only the Sale item). */
  emphasis?: 'sale'
  /** On computers or phones only; left out, on both. */
  show?: 'computers' | 'phones'
}

/** The store's name, as customers read it; the labels below that carry it follow it. */
const NAME = 'Stitchford'

/** Customer care's telephone; its call and WhatsApp links are worked out from it (`telHref`, `whatsappHref`). */
const PHONE = '+91 22 6900 0418'

export const store = {
  name: NAME,
  /** The name as the header and footer write it; src/theme/logo.ts draws this word (src/ui/Wordmark). */
  wordmark: 'stitchford',
  /**
   * The home page's description for search engines and link previews, and that of a page without its
   * own (at most 160 characters, its facts filled in).
   */
  description:
    'Shop men’s shirts in Oxford cotton, linen, poplin, denim and chambray, made in India in sizes S to 3XL. {{returnsPromise}}, with doorstep pickup.',
  /**
   * The browser tab's title on the home page, and on pages without one of their own, is the name,
   * then these words: "Stitchford: men’s shirts".
   */
  titleLine: 'men’s shirts',
  /**
   * The description and the title's words while the shop sells only women's or only men's clothing
   * (spec SIDES.md §12.4); a side left out keeps the words above. Stitchford sells men's clothing
   * only, so the words above already are the one side's: both stay empty.
   */
  oneSide: {
    description: {} as Partial<Record<Side, string>>,
    titleLine: {} as Partial<Record<Side, string>>,
  },
  /**
   * The browser's toolbar colour on phones (`<meta name="theme-color">`). Keep it the same as the
   * page ground, `--c-oxford` in tokens.css; tests/unit/theme.test.ts checks that they match.
   */
  themeColor: '#eef0ee',
  /** Order numbers read SF-0419 (and invoices SF/2026-27/0419); returns read RT-0120. Capital letters only. */
  orderPrefix: 'SF',
  returnPrefix: 'RT',
  /** Names of the cookies and browser storage the shop keeps (also listed on the cookie policy page). */
  storageKeys: {
    session: 'stitchford_session',
    side: 'stitchford_side',
    pin: 'stitchford_pin',
    /** Where a page was going, for the moment in which a new version of the shop takes its place (src/ui/after-update.ts). */
    note: 'stitchford_note',
    /** The size address labels print at, on the computer they are printed from (staff only). */
    labelSize: 'stitchford_label_size',
    /** The office's own sign-in (staff only; never set for customers). */
    staff: 'stitchford_staff',
  },
  /** The staff office at /admin: its name in the header and the browser tab. */
  office: {
    name: 'Stitchford office',
  },
  /** The UPI ID payments are made to, shown in the UPI QR code (the test gateway's stand-in until a real one is connected). */
  upiPayee: 'stitchford@icici',
  legalName: 'Stitchford Clothing Private Limited',
  registeredOffice: '14 Rampart Row, Kala Ghoda, Mumbai, Maharashtra 400001',
  /** The seller's GST state (CGST + SGST or IGST) is its first two digits: 27, Maharashtra. */
  gstin: '27ABCDE1234F1Z5',
  grievanceOfficer: {
    name: 'Rohan Desai',
    email: 'grievance@stitchford.com',
    phone: '+91 22 6900 0419',
  },
  /** Customer care (the key keeps its first name, which the stored contact settings use). */
  clientServices: {
    phone: PHONE,
    email: 'care@stitchford.com',
    hours: 'Monday to Saturday, 10 am to 7 pm IST',
  },
  locale: 'en-IN',
  currency: 'INR',
  timeZone: 'Asia/Kolkata',
  season: 'Winter 2026',
  /**
   * The line above the header. Its promise and days are facts ({{freeDeliveryPromise}} words itself:
   * "Free delivery across India" once standard delivery costs nothing), so it follows the money
   * rules set in the office (STITCHFORD.md §5, §8).
   */
  announcement: {
    text: '{{freeDeliveryPromise}}, and {{returnsPhrase}}.',
    shortText: '{{freeDeliveryPromise}}',
    link: { label: 'Delivery and returns', href: '/help/delivery' },
  },
  /**
   * The money rules a new store starts with (STITCHFORD.md §5); the office changes them (Settings,
   * Policies). Amounts are in paise and include GST.
   */
  policies: {
    /** Days from delivery to return or exchange an item. */
    returnDays: 15,
    /** Standard delivery: free when the goods (after any discount) come to this or more; the fee below it. */
    freeDeliveryFrom: 999_00,
    standardFee: 79_00,
    /** Next-day express delivery: off to start with; its fee and cut-off hour apply only once it is switched on. */
    expressOn: false,
    expressFee: 149_00,
    expressCutoffHour: 13,
    upiMaxPerTransaction: 1_00_000_00,
    /** Cash on delivery: for orders up to this (goods and delivery, not the fee itself), and its fee. */
    codMaxOrder: 3_000_00,
    codFee: 49_00,
  },
  delivery: {
    /** PIN code prefixes where express next-day delivery is offered (Mumbai, Delhi NCR, Bengaluru). */
    expressPrefixes: ['400', '110', '121', '122', '201', '560'],
    /** Business days from dispatch for standard delivery. Sunday is not a delivery day. */
    standardDays: { metro: 3, sameState: 3, rest: 5, remote: 7 },
    /** Prefixes treated as remote for delivery estimates (North East, J&K, Ladakh, islands). */
    remotePrefixes: ['18', '19', '78', '79', '744', '682555'],
    carrier: 'Delhivery',
  },
  nav: {
    /** The shop sells men's clothing only (STITCHFORD.md §3): the women's menu is kept, empty, so stored menus still parse. */
    women: [] as NavItem[],
    /**
     * The shirt types and T-shirts (STITCHFORD.md §4.1, §4.6) between New in and Sale. A link to a
     * category hidden in Catalogue, Categories is left out of every menu, as T-shirts is to start with.
     */
    men: [
      { label: 'New in', href: '/men/new-in' },
      { label: 'Oxford shirts', href: '/men/oxford-shirts' },
      { label: 'Linen shirts', href: '/men/linen-shirts' },
      { label: 'Cuban collar shirts', href: '/men/cuban-collar-shirts' },
      { label: 'Formal shirts', href: '/men/formal-shirts' },
      { label: 'Denim shirts', href: '/men/denim-shirts' },
      { label: 'T-shirts', href: '/men/t-shirts' },
      { label: 'Fabrics', href: '/fabrics' },
      // The phone menu lists the journal among its smaller links instead (menuLinks).
      { label: 'Journal', href: '/journal', show: 'computers' },
      { label: 'Sale', href: '/men/sale', emphasis: 'sale' },
    ] satisfies NavItem[],
  },
  /** The phone menu's links under the categories (the sign-in, wishlist and Track an order rows come first). */
  menuLinks: [
    { label: 'Journal', href: '/journal' },
    { label: 'Chat with us on WhatsApp', href: `https://wa.me/${PHONE.replace(/\D/g, '')}` },
    { label: 'Contact us', href: '/help/contact' },
    { label: 'Returns & exchanges', href: '/help/returns' },
  ] satisfies NavItem[],
  /** Searches offered in the search dialog and when a search finds nothing. */
  popularSearches: [
    { label: 'Oxford shirt', query: 'oxford' },
    { label: 'Linen shirt', query: 'linen' },
    { label: 'Cuban collar', query: 'cuban' },
    { label: 'Pinstripe', query: 'pinstripe' },
    { label: 'Denim shirt', query: 'denim' },
  ],
  footer: {
    newsletter: {
      title: 'Join our newsletter',
      text: 'Be the first to know about new arrivals, collections and offers.',
    },
    columns: [
      {
        title: 'Customer care',
        links: [
          { label: 'Contact us', href: '/help/contact' },
          { label: 'Delivery', href: '/help/delivery' },
          { label: 'Returns & exchanges', href: '/help/returns' },
          { label: 'Track an order', href: '/track' },
          { label: 'Size guide', href: '/help/size-guide' },
          { label: 'FAQs', href: '/help/faqs' },
        ],
      },
      {
        title: 'About',
        links: [
          { label: `About ${NAME}`, href: '/about' },
          { label: 'Journal', href: '/journal' },
          { label: 'Fabrics', href: '/fabrics' },
        ],
      },
      {
        title: 'Legal',
        links: [
          { label: 'Terms of sale', href: '/legal/terms' },
          { label: 'Privacy policy', href: '/legal/privacy' },
          { label: 'Cookies', href: '/legal/cookies' },
          { label: 'Accessibility', href: '/legal/accessibility' },
          { label: 'Grievance redressal', href: '/legal/grievance' },
        ],
      },
    ],
    acceptedPayments: ['UPI', 'RuPay', 'Visa', 'Mastercard', 'Amex', 'Net banking', 'Cash on delivery'],
    acceptedPaymentsSentence:
      'We accept UPI, RuPay, Visa, Mastercard, American Express and net banking. Cash on delivery is available on eligible orders.',
    regionLine: 'We deliver across India. Prices are in ₹ and include GST.',
  },
} as const

export type Store = typeof store
