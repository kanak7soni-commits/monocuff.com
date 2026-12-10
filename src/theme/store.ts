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
}

/** The store's name, as customers read it; the labels below that carry it follow it. */
const NAME = 'monocuff'

/** Client services' telephone; its call and WhatsApp links are worked out from it (`telHref`, `whatsappHref`). */
const PHONE = '+91 22 6900 0418'

export const store = {
  name: NAME,
  /** The header's and footer's letters: the name as the brand writes it, set as text until the SVG wordmark (src/ui/Wordmark) arrives. */
  wordmark: 'monocuff',
  /** For search engines and link previews when a page has no description of its own (at most 160 characters). */
  description:
    'Men’s shirts in oxford, linen, poplin and denim, from ₹699. Free delivery on orders of ₹999 or more, easy 15-day returns and cash on delivery.',
  /**
   * The browser tab's title on pages without one of their own is the name, then these words:
   * "monocuff: men’s shirts".
   */
  titleLine: 'men’s shirts',
  /**
   * The description and the title's words while the shop sells only women's or only men's clothing
   * (spec SIDES.md §12.4); a side left out keeps the words above. monocuff sells men's shirts only,
   * so the words above already are the one side's: both stay empty.
   */
  oneSide: {
    description: {} as Partial<Record<Side, string>>,
    titleLine: {} as Partial<Record<Side, string>>,
  },
  /**
   * The browser's toolbar colour on phones (`<meta name="theme-color">`). Keep it the same as the
   * page ground, `--c-chambray` in tokens.css; tests/unit/theme.test.ts checks that they match.
   */
  themeColor: '#f0f1f3',
  /** Order numbers read MC-0419 (and invoices MC/2026-27/0419); returns read RT-0120. Capital letters only. */
  orderPrefix: 'MC',
  returnPrefix: 'RT',
  /** Names of the cookies and browser storage the shop keeps (also listed on the cookie policy page). */
  storageKeys: {
    session: 'monocuff_session',
    side: 'monocuff_side',
    pin: 'monocuff_pin',
    /** The office's own sign-in (staff only; never set for customers). */
    staff: 'monocuff_staff',
  },
  /** The staff office at /admin: its name in the header and the browser tab. */
  office: {
    name: 'monocuff office',
  },
  /** The UPI ID payments are made to, shown in the UPI QR code (the test gateway's stand-in until a real one is connected). */
  upiPayee: 'monocuff@icici',
  legalName: 'Monocuff Clothing Private Limited',
  registeredOffice: '14 Rampart Row, Kala Ghoda, Mumbai, Maharashtra 400001',
  /** The seller's GST state (CGST + SGST or IGST) is its first two digits: 27, Maharashtra. */
  gstin: '27ABCDE1234F1Z5',
  grievanceOfficer: {
    name: 'Rohan Desai',
    email: 'grievance@monocuff.com',
    phone: '+91 22 6900 0419',
  },
  clientServices: {
    phone: PHONE,
    email: 'care@monocuff.com',
    hours: 'Monday to Saturday, 10 am to 7 pm IST',
  },
  atelier: {
    name: `${NAME} Atelier`,
    address: '14 Rampart Row, Kala Ghoda, Mumbai 400001',
    shortAddress: '14 Rampart Row, Kala Ghoda, Mumbai',
    /** "Book a fitting at our atelier in Kala Ghoda, Mumbai" */
    area: 'Kala Ghoda, Mumbai',
    /** "our Mumbai atelier" */
    city: 'Mumbai',
  },
  locale: 'en-IN',
  currency: 'INR',
  timeZone: 'Asia/Kolkata',
  season: 'Winter 2026',
  announcement: {
    text: 'Order by Tuesday 3 November for delivery before Diwali. Gift wrapping is complimentary.',
    shortText: 'Order by 3 November for delivery before Diwali',
    link: { label: 'Book a fitting', href: '/services/fittings' },
  },
  policies: {
    returnDays: 30,
    alterationDays: 30,
    /** Amounts are in paise. */
    expressFee: 75_000,
    expressCutoffHour: 13,
    upiMaxPerTransaction: 1_00_000_00,
    codMaxOrder: 50_000_00,
    giftCardFrom: 5_000_00,
    emiMinOrder: 15_000_00,
    emiNoCostMonths: [3, 6] as const,
    emiInterestMonths: [9, 12] as const,
    emiAnnualInterestRate: 0.15,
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
    women: [
      { label: 'New in', href: '/women/new-in' },
      { label: 'Coats & jackets', href: '/women/coats-jackets' },
      { label: 'Knitwear', href: '/women/knitwear' },
      { label: 'Shirts & blouses', href: '/women/shirts-blouses' },
      { label: 'Dresses', href: '/women/dresses' },
      { label: 'Trousers & skirts', href: '/women/trousers-skirts' },
      { label: 'Accessories', href: '/women/accessories' },
      { label: 'Fabrics', href: '/fabrics' },
      { label: 'Journal', href: '/journal' },
      { label: 'Sale', href: '/women/sale', emphasis: 'sale' },
    ] satisfies NavItem[],
    men: [
      { label: 'New in', href: '/men/new-in' },
      { label: 'Coats & jackets', href: '/men/coats-jackets' },
      { label: 'Tailoring', href: '/men/tailoring' },
      { label: 'Knitwear', href: '/men/knitwear' },
      { label: 'Shirts', href: '/men/shirts' },
      { label: 'Trousers', href: '/men/trousers' },
      { label: 'Accessories', href: '/men/accessories' },
      { label: 'Fabrics', href: '/fabrics' },
      { label: 'Journal', href: '/journal' },
      { label: 'Sale', href: '/men/sale', emphasis: 'sale' },
    ] satisfies NavItem[],
  },
  /** The services column of the desktop nav's panels. */
  services: [
    { label: 'Complimentary sleeve and hem alterations', href: '/services/fittings#alterations' },
    { label: 'Book a fitting', href: '/services/fittings#book' },
    { label: 'Repairs', href: '/services/fittings#repairs' },
  ] satisfies NavItem[],
  /** The phone menu's links under the categories (the sign-in, wishlist and Track an order rows come first). */
  menuLinks: [
    { label: 'Journal', href: '/journal' },
    { label: 'Gift cards', href: '/gift-cards' },
    { label: 'Book a fitting', href: '/services/fittings#book' },
    { label: 'Chat on WhatsApp', href: `https://wa.me/${PHONE.replace(/\D/g, '')}` },
    { label: 'Contact us', href: '/help/contact' },
    { label: 'Returns & exchanges', href: '/help/returns' },
  ] satisfies NavItem[],
  /** Searches offered in the search dialog and when a search finds nothing. */
  popularSearches: [
    { label: 'Trench coat', query: 'trench' },
    { label: 'Wool coat', query: 'wool coat' },
    { label: 'Loden', query: 'loden' },
    { label: 'Silk slip', query: 'silk' },
    { label: 'Merino knitwear', query: 'merino' },
  ],
  footer: {
    newsletter: {
      title: 'Letters from the atelier',
      text: 'A monthly letter about fabric, making and new arrivals.',
    },
    columns: [
      {
        title: 'Client services',
        links: [
          { label: 'Contact us', href: '/help/contact' },
          { label: 'Delivery', href: '/help/delivery' },
          { label: 'Returns & exchanges', href: '/help/returns' },
          { label: 'Track an order', href: '/track' },
          { label: 'Size guide', href: '/help/size-guide' },
          { label: 'Gift cards', href: '/gift-cards' },
          { label: 'FAQs', href: '/help/faqs' },
        ],
      },
      {
        title: 'The house',
        links: [
          { label: `About ${NAME}`, href: '/about' },
          { label: 'The atelier', href: '/about/atelier' },
          { label: 'Journal', href: '/journal' },
          { label: 'Fabrics', href: '/fabrics' },
          { label: 'Fittings & repairs', href: '/services/fittings' },
          { label: 'Careers', href: '/about/careers' },
        ],
      },
      {
        title: 'Legal',
        links: [
          { label: 'Terms of sale', href: '/legal/terms' },
          { label: 'Privacy policy', href: '/legal/privacy' },
          { label: 'Cookie settings', href: '/legal/cookies' },
          { label: 'Accessibility', href: '/legal/accessibility' },
          { label: 'Grievance redressal', href: '/legal/grievance' },
        ],
      },
    ],
    acceptedPayments: ['UPI', 'RuPay', 'Visa', 'Mastercard', 'Amex', 'Net banking', 'EMI'],
    acceptedPaymentsSentence:
      'We accept UPI, RuPay, Visa, Mastercard, American Express, net banking and EMI.',
    regionLine: 'Delivering across India. Prices in ₹, including GST.',
  },
} as const

export type Store = typeof store
