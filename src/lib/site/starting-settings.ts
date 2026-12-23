/**
 * The settings a fresh database starts with, and the defaults for any group with no stored value:
 * read from src/theme/store.ts and the stand-in promises of src/content/facts.ts, so a store reskinned
 * in those files before its first deployment starts with its own values. After that, the office
 * owns them (README "Reskin").
 *
 * Pure: no files are read, so the content builders (src/content) can use it in any bundle. The
 * appearance's colours are read from tokens.css by the loader (src/server/site/starting-content.ts);
 * here they are empty, which means "as tokens.css".
 */

import { standIn, STAND_IN_AMOUNTS } from '@/content/facts'
import { STARTING_CLOTHING_GST } from '@/lib/gst'
import { STARTING_HOUSE_FACE } from '@/theme/faces'
import { store } from '@/theme/store'
import { ALL_PAY_METHODS } from '@/lib/pay-methods'
import { STARTING_PACKING, STARTING_RETURN_REASONS } from '@/lib/return-terms'
import { MONDAY_TO_SATURDAY } from '@/lib/working-days'
import { startingCouriers, type SiteSettings } from './settings'
import { STANDARD_HEADING, STANDARD_MESSAGES } from './shop-status'
import { WORDS_ADDED_LATER } from './wording'

const p = store.policies
const cs = store.clientServices

export const startingSettings: SiteSettings = {
  store: {
    name: store.name,
    wordmark: store.wordmark,
    logo: null,
    logoDark: null,
    icon: null,
    sharePicture: null,
    description: store.description,
    titleLine: store.titleLine,
    verification: { google: '', meta: '' },
    oneSide: {
      description: { ...store.oneSide.description },
      titleLine: { ...store.oneSide.titleLine },
    },
    season: store.season,
    officeName: store.office.name,
  },
  contact: {
    legalName: store.legalName,
    registeredOffice: store.registeredOffice,
    parcels: { address: '', phone: '' },
    gstin: store.gstin,
    cin: '',
    maker: { name: '', address: '' },
    upiPayee: store.upiPayee,
    clientServices: { phone: cs.phone, email: cs.email, hours: cs.hours },
    whatsapp: { on: true, phone: '' },
    grievanceOfficer: { ...store.grievanceOfficer },
    invoice: { prefix: store.orderPrefix, pan: '', signatory: '', note: '' },
    packingNote: '',
    clothingGst: STARTING_CLOTHING_GST,
  },
  policies: {
    returnDays: p.returnDays,
    freeDeliveryFrom: p.freeDeliveryFrom,
    standardFee: p.standardFee,
    remoteFee: null,
    expressOn: p.expressOn,
    expressFee: p.expressFee,
    expressFreeFrom: null,
    expressCutoffHour: p.expressCutoffHour,
    payMethods: ALL_PAY_METHODS.map((way) => ({ ...way })),
    upiMaxPerTransaction: p.upiMaxPerTransaction,
    codMaxOrder: p.codMaxOrder,
    codMinOrder: 0,
    codExcludedPins: [],
    codCheck: 'none',
    codFee: p.codFee,
    holdMinutes: 15,
    minOrder: 0,
    maxPerItem: 5,
    maxItems: null,
    lowStockShown: true,
    lowStockSize: 2,
    lowStockProduct: 3,
    officeLowStock: 3,
    notifyOn: true,
    deliveryNotesOn: false,
    newsletterTickOn: true,
    gstinOn: true,
    guestOn: true,
    reviewsOn: true,
    returnFee: 0,
    returnsBy: 'pickup',
    firstPickupDay: 1,
    packing: STARTING_PACKING,
    exchangesOn: true,
    exchangeHandover: 'pickup',
    saleReturns: 'policy',
    percentOffShown: false,
    returnReasons: STARTING_RETURN_REASONS,
    customerCancelOn: false,
    promises: {
      returnCheckDays: standIn.returnCheckDays,
      refundWindow: standIn.refundWindow,
      fastRefundWindow: standIn.fastRefundWindow,
      whatsappReply: standIn.whatsappReply,
      pickupHours: standIn.pickupHours,
      emailReply: standIn.emailReply,
      selfShipCap: STAND_IN_AMOUNTS.selfShipCap,
      damageReportHours: standIn.damageReportHours,
      faultMonths: standIn.faultMonths,
      deliveryAttempts: standIn.deliveryAttempts,
      accessibilityReplyDays: standIn.accessibilityReplyDays,
      inactiveAccountYears: standIn.inactiveAccountYears,
    },
  },
  delivery: {
    expressPrefixes: [...store.delivery.expressPrefixes],
    expressCities: STAND_IN_AMOUNTS.expressCities,
    standardDays: { ...store.delivery.standardDays },
    remotePrefixes: [...store.delivery.remotePrefixes],
    dispatchDays: [...MONDAY_TO_SATURDAY],
    courierDays: [...MONDAY_TO_SATURDAY],
    holidays: [],
    prepareDays: 1,
    dispatchCutoffHour: 12,
    notServed: [],
    notServedMessage: 'We do not currently deliver to this PIN code.',
    pinCodes: [],
    couriers: startingCouriers(store.delivery.carrier),
    deliveryCode: 'shop',
  },
  status: { mode: 'open', heading: STANDARD_HEADING, message: STANDARD_MESSAGES.paused, startsAt: null, opensAt: null },
  announcement: {
    on: true,
    text: store.announcement.text,
    shortText: store.announcement.shortText,
    link: { ...store.announcement.link },
    checkout: false,
    days: { on: false, text: '', shortText: '', link: { label: '', href: '' }, from: null, until: null },
  },
  menus: {
    nav: {
      women: store.nav.women.map((item) => ({ ...item })),
      men: store.nav.men.map((item) => ({ ...item })),
    },
    menuLinks: store.menuLinks.map((item) => ({ ...item })),
    itemCounts: true,
    popularSearches: store.popularSearches.map((item) => ({ ...item })),
    social: [],
    footer: {
      newsletter: { on: true, ...store.footer.newsletter },
      columns: store.footer.columns.map((column) => ({ title: column.title, links: column.links.map((link) => ({ ...link })) })),
      acceptedPayments: [...store.footer.acceptedPayments],
      acceptedPaymentsSentence: store.footer.acceptedPaymentsSentence,
      regionLine: store.footer.regionLine,
    },
  },
  words: {
    // No links of its own: the shop's usual ones (src/lib/sides.ts, notFoundLinks).
    notFound: { heading: 'Page not found', text: 'The page you are looking for may have moved or is no longer available.', links: [] },
    bag: { heading: 'Your bag is empty', text: 'Explore our range, with {{freeDelivery}}.' },
    wishlist: { heading: 'Your wishlist is empty', text: 'Explore our range, and add the items you like to your wishlist.' },
    search: { text: 'Please check the spelling or try a more general term, such as a colour or a fabric.' },
    error: { heading: 'Something went wrong', text: 'Please try again. If the problem continues, contact customer care on {{phoneLink}}.' },
    signIn: {
      heading: 'Sign in or create an account',
      text: 'We will create your account when you enter your code. With an account you can:',
      benefits: ['Track orders and returns', 'Keep your wishlist on every device', 'Check out faster'],
    },
    ...WORDS_ADDED_LATER,
  },
  appearance: {
    colours: {},
    houseFace: STARTING_HOUSE_FACE,
    wordmarkTracking: null,
  },
  // The shop sells men's clothing only (STITCHFORD.md §3); nothing in the office can open women's.
  sides: { women: false, men: true },
}
