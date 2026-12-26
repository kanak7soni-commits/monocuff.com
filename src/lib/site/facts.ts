/**
 * Facts: live values the site's words state, written {{returnDays}} in stored text and replaced
 * with the value from the settings when a page renders (also in meta descriptions, structured data
 * and messages). Changing the return window in the office therefore changes every page that states
 * it, as editing src/theme/store.ts did before. Each fact has a plain label and description for
 * editors (the facts menu) and says how it is worked out from the settings, so stored words never
 * need arithmetic on a fact: phrases such as the standard delivery times are facts of their own.
 *
 * Pure. `withFacts(text, values)` resolves one string, `resolveFacts(document, values)` a whole
 * document; `unknownFacts(text)` lists names that are not facts (refused when saving).
 */

import { hourLabel } from '@/content/facts'
import { formatFullDate } from '@/lib/dates'
import { clothingRatesPhrase, type ClothingGst } from '@/lib/gst'
import { formatINR } from '@/lib/money'
import { cardsListed, listed, offeredMethods, onlyCash, payByPhrase } from '@/lib/pay-methods'
import { besideCities } from '@/lib/pin-states'
import { couriersOn, usualCourier } from '@/lib/courier'
import { cashOnDeliveryListed, cashOnDeliveryPhrase, deliveryChargesPhrase, expressChargePhrase, freeDeliveryPhrase } from '@/lib/product-display'
import { refundPlace, refundWithin } from '@/lib/refunds'
import { courierChargePolicy, packingFor, returnCostSentence, returnsAndExchangesPhrase, returnsPhrase, returnTerms, sentenceCase } from '@/lib/return-terms'
import { dispatchPhrase, standardTimesPhrase, weekdaysPhrase } from '@/lib/working-days'
import { HOUSE_FACES, STARTING_HOUSE_FACE } from '@/theme/faces'
import { store } from '@/theme/store'
import { menusOnShop } from './menus'
import { returnAddress } from './parcels'
import { withoutPickup } from './pickup'
import { midSentence, offersWhatsapp, sellerStateCode, sellerStateName, telHref, whatsappHref, whatsappNumber, type SettingsGroup, type SiteSettings } from './settings'
import { withoutWhatsapp } from './whatsapp'
import { startingSettings } from './starting-settings'

export type FactGroup = 'Store' | 'Contact' | 'Policies' | 'Service promises' | 'Delivery'

export interface FactDefinition {
  name: string
  /** What editors see in the facts menu: "Days to return". */
  label: string
  /** When to use it, in a sentence. */
  description: string
  group: FactGroup
  /** Written as a link ([label](address)): use it where a link may go. */
  link?: boolean
  /**
   * About express delivery, which the shop offers only while it is switched on (Settings, Policies):
   * the facts menu offers it only then, so no new words promise express while it is off.
   */
  express?: boolean
  /** About WhatsApp, offered in the facts menu only while the shop offers it (Settings, Contact and legal); words that state it are then left out of the shop (./whatsapp.ts). */
  whatsapp?: boolean
  /** The same for doorstep pickup, while customers send their returns themselves (Settings, Policies; ./pickup.ts). */
  pickup?: boolean
  /** Its setting may be left empty: offered in the facts menu only once it has a value. */
  whenSet?: boolean
  /** Written for the middle of a sentence ("every day, 9 am to 8 pm IST"): it takes a capital where it opens one. */
  phrase?: boolean
  /**
   * May be written inside a link's address (`addressFactsProblem`): `href`, an address of its own
   * worked out from a checked setting ({{phoneHref}}, {{whatsappHref}}); `mailto`, a checked email
   * address, straight after "mailto:" only. No other fact may: a later change to it would move a
   * link that was checked when it was saved.
   */
  address?: 'href' | 'mailto'
  /** The value, from the settings. */
  compute: (settings: SiteSettings) => string
}

/** To complete "Headings are set in …": the house typeface in use and whose it is. */
function headingTypeface({ appearance }: SiteSettings): string {
  const { label, source } = HOUSE_FACES.find((face) => face.key === appearance.houseFace) ?? HOUSE_FACES.find((face) => face.key === STARTING_HOUSE_FACE)!
  return `[${label}](${source}) by the ${label} Project Authors`
}

const homeState = (s: Pick<SiteSettings, 'contact'>) => sellerStateName(s.contact.gstin) ?? 'the home state'
/** The home state named after the express cities: "the rest of Maharashtra", all of it where none of them lies in it, or null where they and the remote areas hold all of it. */
export const homeStateBeside = (s: Pick<SiteSettings, 'contact' | 'delivery'>) =>
  besideCities({ name: homeState(s), code: sellerStateCode(s.contact.gstin) }, s.delivery.expressPrefixes, s.delivery.remotePrefixes)

/**
 * To complete "GST on clothing is …": the rates with the day they began, and the next change with its
 * own day, so the words stay true on both sides of it.
 */
function clothingGstPhrase(gst: ClothingGst): string {
  const day = (iso: string) => formatFullDate(new Date(`${iso}T12:00:00+05:30`))
  const now = `${clothingRatesPhrase(gst)}, under the rates in force from ${day(gst.from)}`
  return gst.next ? `${now}. From ${day(gst.next.from)}, it is ${clothingRatesPhrase(gst.next)}` : now
}

/** The help page's opening: how long, an exchange while it is offered, and what each costs. */
function returnPolicySentences(s: SiteSettings): string {
  const terms = returnTerms(s.policies)
  return `You can return an item${terms.exchanges ? ', or exchange it for another size,' : ''} within ${terms.days} days of delivery. ${returnCostSentence(terms)}`
}

/** The three dates offered, to complete "Choose a pickup date from …". */
function pickupDates({ policies: { firstPickupDay } }: SiteSettings): string {
  return firstPickupDay === 1 ? 'the next three working days' : `three working days, starting ${firstPickupDay} working days after your request`
}

function exchangeDelivery({ policies }: SiteSettings): string {
  if (policies.returnsBy === 'customer') return 'we will send the new size once we have received the original item'
  return policies.exchangeHandover === 'pickup' ? 'the courier will deliver the new size when collecting the original item' : 'we will send the new size once the original item has been collected'
}

/** To complete "If an item does not fit, you can …". A customer who sends the item pays the courier first, so an exchange is then not called free. */
function fitPromise({ policies }: SiteSettings): string {
  if (!policies.exchangesOn) return 'return it'
  return `exchange it for another size${policies.returnsBy === 'pickup' ? ' free of charge' : ''}`
}

/** The answer to "What if an item does not fit?". */
function fitHelp(s: SiteSettings): string {
  const { returnDays, exchangesOn, returnsBy } = s.policies
  const promise = `You can ${fitPromise(s)} within ${returnDays} days of delivery.`
  if (!exchangesOn) return `${promise} Request the return in [Orders & returns](/account), and place a new order for the size you need.`
  const how = returnsBy === 'pickup' ? `Request the exchange in [Orders & returns](/account), and ${exchangeDelivery(s)}.` : `Request the exchange in [Orders & returns](/account) and send us the item by tracked courier. ${sentenceCase(exchangeDelivery(s))}.`
  return `${promise} ${how} If your size is sold out, we will refund you instead.`
}

/** How Sale items can be returned (Settings, Policies): a sentence for the help page, and words for the Sale page's introduction. */
function saleReturns(s: SiteSettings): { sentence: string; phrase: string } {
  const { returnDays, returnsBy, saleReturns: rule } = s.policies
  const pickup = returnsBy === 'pickup'
  if (rule === 'policy') return { sentence: 'The same conditions apply to sale items.', phrase: `${returnsPhrase(returnTerms(s.policies))}${pickup ? ' and doorstep pickup' : ''}` }
  if (rule === 'exchange') {
    return {
      sentence: 'Sale items can be exchanged for another size, but not returned for a refund, unless they are faulty, delivered late or not what you ordered.',
      phrase: `${pickup ? 'free ' : ''}size exchanges within ${returnDays} days`,
    }
  }
  return { sentence: 'Sale items cannot be returned or exchanged, unless they are faulty, delivered late or not what you ordered.', phrase: 'delivery across India' }
}

/** To complete "If no one is available to receive the parcel, …". */
function missedDelivery({ policies: { promises } }: SiteSettings): string {
  const attempts = promises.deliveryAttempts
  return attempts === 1
    ? 'it will be returned to us'
    : `the courier will call you and attempt delivery again on the next working day. After ${attempts} unsuccessful attempts, the parcel will be returned to us`
}

function codRefundTimes({ policies: { promises } }: SiteSettings): string {
  const { fastRefundWindow: upi, refundWindow: bank } = promises
  return upi === bank ? `Within ${upi}` : `Within ${upi} to a UPI ID, or within ${bank} to a bank account`
}

const mailLink = (email: string) => `[${email}](mailto:${email})`

/*
 * Who the shop sells to and what it sells. The shop sells men's clothing only (STITCHFORD.md §3) and
 * nothing in the office can open women's, so these no longer follow the stored sides; they stay
 * facts so that pages an owner has written with them keep reading well. "Clothing", not "shirts":
 * the words stay true when the shop adds another product type (STITCHFORD.md §1).
 */
const sidesPhrase = () => 'men'
const clothingPhrase = () => 'men’s clothing'

export const FACTS = [
  // Store
  { name: 'name', label: 'Store name', description: 'The store’s name, as customers see it.', group: 'Store', compute: (s) => s.store.name },
  { name: 'season', label: 'Season', description: 'The current season, for example Winter 2026.', group: 'Store', compute: (s) => s.store.season },

  // The shop: men's clothing (STITCHFORD.md §1, §3)
  { name: 'sidesPhrase', label: 'Who we sell to', description: 'Who the shop sells to, for example “Clothing for men, made in India”.', group: 'Store', compute: sidesPhrase },
  { name: 'clothingPhrase', label: 'What we sell', description: 'What the shop sells, for example “Shop men’s clothing for work and the weekend”.', group: 'Store', compute: clothingPhrase },
  { name: 'headingTypeface', label: 'Heading font', description: 'The heading font chosen in Appearance, with a link to its source, for the Credits page.', group: 'Store', link: true, compute: headingTypeface },

  // Contact and legal
  { name: 'legalName', label: 'Legal name', description: 'The company’s registered name, for terms and invoices.', group: 'Contact', compute: (s) => s.contact.legalName },
  { name: 'registeredOffice', label: 'Registered office', description: 'The company’s registered address.', group: 'Contact', compute: (s) => s.contact.registeredOffice },
  { name: 'returnAddress', label: 'Address for returns', description: 'The name, address and telephone number for parcels that customers return. The registered office is used if the address for parcels and returns is blank.', group: 'Contact', compute: returnAddress },
  { name: 'gstin', label: 'GSTIN', description: 'The company’s GST number.', group: 'Contact', compute: (s) => s.contact.gstin },
  { name: 'cin', label: 'Company CIN', description: 'The company’s Corporate Identity Number, for the terms and the contact page.', group: 'Contact', whenSet: true, compute: (s) => s.contact.cin },
  {
    name: 'clothingMade',
    label: 'Who makes the clothing',
    description: 'A sentence for the terms of sale: that you manufacture the clothing, or that it is manufactured for you when you have entered a manufacturer.',
    group: 'Contact',
    compute: (s) =>
      s.contact.maker.name
        ? 'The clothing offered on this website is manufactured for us and sold under our own brand name.'
        : 'We manufacture the clothing offered on this website and sell it under our own brand name.',
  },
  { name: 'clothingGst', label: 'GST on clothing', description: 'To complete “GST on clothing is …”: the rates, the price limit and the date they began, with the next change once you have entered it.', group: 'Contact', compute: (s) => clothingGstPhrase(s.contact.clothingGst) },
  { name: 'homeState', label: 'Home state', description: 'The state in which the company is registered, taken from the GSTIN.', group: 'Contact', compute: homeState },
  { name: 'phone', label: 'Telephone number', description: 'The customer care telephone number, as text.', group: 'Contact', compute: (s) => s.contact.clientServices.phone },
  { name: 'phoneHref', label: 'Telephone link address', description: 'The address to use in a link that starts a call, for example [Call us](…).', group: 'Contact', address: 'href', compute: (s) => telHref(s.contact.clientServices.phone) },
  { name: 'phoneLink', label: 'Telephone link', description: 'The customer care telephone number, as a link that starts a call.', group: 'Contact', link: true, compute: (s) => `[${s.contact.clientServices.phone}](${telHref(s.contact.clientServices.phone)})` },
  { name: 'whatsappHref', label: 'WhatsApp link address', description: 'The address to use in a link that opens a WhatsApp chat, for example [Chat with us](…).', group: 'Contact', address: 'href', whatsapp: true, compute: (s) => whatsappHref(whatsappNumber(s.contact)) },
  { name: 'email', label: 'Email address', description: 'The customer care email address, as text.', group: 'Contact', address: 'mailto', compute: (s) => s.contact.clientServices.email },
  { name: 'emailLink', label: 'Email link', description: 'The customer care email address, as a link that opens a new email.', group: 'Contact', link: true, compute: (s) => mailLink(s.contact.clientServices.email) },
  { name: 'hours', label: 'Opening hours', description: 'When customer care is available, for example Monday to Saturday, 10 am to 7 pm IST.', group: 'Contact', phrase: true, compute: (s) => midSentence(s.contact.clientServices.hours) },
  { name: 'grievanceName', label: 'Grievance Officer', description: 'The Grievance Officer’s name.', group: 'Contact', compute: (s) => s.contact.grievanceOfficer.name },
  { name: 'grievanceEmailLink', label: 'Grievance Officer’s email link', description: 'The Grievance Officer’s email address, as a link that opens a new email.', group: 'Contact', link: true, compute: (s) => mailLink(s.contact.grievanceOfficer.email) },
  { name: 'grievancePhoneLink', label: 'Grievance Officer’s telephone link', description: 'The Grievance Officer’s telephone number, as a link that starts a call.', group: 'Contact', link: true, compute: (s) => `[${s.contact.grievanceOfficer.phone}](${telHref(s.contact.grievanceOfficer.phone)})` },
  { name: 'sessionCookie', label: 'Bag and sign-in cookie', description: 'The name of the cookie that remembers a customer’s bag and sign-in. It cannot be changed.', group: 'Contact', compute: () => store.storageKeys.session },
  { name: 'sideCookie', label: 'Department cookie', description: 'The name of the cookie that remembers the department last viewed. The shop has one department, so this cookie is not in use.', group: 'Contact', compute: () => store.storageKeys.side },

  // Policies: the money rules (STITCHFORD.md §5) and the return window
  { name: 'returnDays', label: 'Days to return', description: 'The number of days after delivery within which an item can be returned or exchanged.', group: 'Policies', compute: (s) => String(s.policies.returnDays) },
  { name: 'returnsPromise', label: 'Returns wording', description: 'A phrase to start a sentence, for example “Free returns within 15 days”, or “Returns within 15 days for a fee of ₹99” when there is a return fee.', group: 'Policies', compute: (s) => sentenceCase(returnsPhrase(returnTerms(s.policies))) },
  { name: 'returnsPhrase', label: 'Returns wording, within a sentence', description: 'The same phrase for the middle of a sentence, for example “free returns within 15 days”.', group: 'Policies', compute: (s) => returnsPhrase(returnTerms(s.policies)) },
  {
    name: 'returnsAndExchanges',
    label: 'Returns and exchanges wording',
    description: 'A phrase to start a sentence, for example “Free returns and size exchanges within 15 days of delivery”. Exchanges are named only while you offer them.',
    group: 'Policies',
    // The number stays with its unit, as in the home page’s row of services.
    compute: (s) => sentenceCase(returnsAndExchangesPhrase(returnTerms(s.policies), `within ${s.policies.returnDays}\u00a0days of delivery`, 'size exchanges')),
  },
  { name: 'returnPolicy', label: 'Return policy in brief', description: 'Sentences that say how long customers have, whether they can exchange, and what it costs.', group: 'Policies', compute: returnPolicySentences },
  { name: 'fitPromise', label: 'If an item does not fit', description: 'To complete “If an item does not fit, you can …”, for example “exchange it for another size free of charge”, or “return it” while exchanges are not offered.', group: 'Policies', compute: fitPromise },
  { name: 'fitHelp', label: 'What to do if an item does not fit', description: 'Sentences that explain how to exchange an item, or how to return it while exchanges are not offered.', group: 'Policies', link: true, compute: fitHelp },
  { name: 'exchangeDelivery', label: 'Delivery of an exchange', description: 'A sentence that says when the new size is delivered: at the pickup, or sent afterwards.', group: 'Policies', compute: (s) => `${sentenceCase(exchangeDelivery(s))}.` },
  { name: 'doorstepPickup', label: 'Pickup wording', description: '“free doorstep pickup”, or “doorstep pickup” when there is a return fee.', group: 'Policies', pickup: true, compute: (s) => (s.policies.returnFee > 0 ? 'doorstep pickup' : 'free doorstep pickup') },
  { name: 'packing', label: 'Packing instructions', description: 'How customers pack a return, as written in Settings, Policies.', group: 'Policies', whenSet: true, compute: (s) => packingFor(s.policies, s.policies.returnsBy) },
  { name: 'courierCharge', label: 'Courier charge for returns', description: 'Sentences that say what you reimburse when a customer sends a return by courier, and that you reimburse the full charge when the fault is yours.', group: 'Policies', compute: (s) => courierChargePolicy(s.policies.promises.selfShipCap) },
  { name: 'returnFee', label: 'Return fee', description: 'The fee deducted from the refund of a return, for example ₹99. It is not charged for a faulty, incorrect or late item.', group: 'Policies', compute: (s) => formatINR(s.policies.returnFee) },
  { name: 'limitedReturns', label: 'Items with other return terms', description: 'To complete “Some items …”: “cannot be returned, or can only be exchanged for another size”, or “cannot be returned” while exchanges are not offered.', group: 'Policies', compute: (s) => (s.policies.exchangesOn ? 'cannot be returned, or can only be exchanged for another size' : 'cannot be returned') },
  { name: 'saleReturns', label: 'Returns of Sale items', description: 'A sentence that says how Sale items can be returned.', group: 'Policies', compute: (s) => saleReturns(s).sentence },
  { name: 'saleReturnsPhrase', label: 'Returns of Sale items, within a sentence', description: 'To complete “Shop at sale prices, with …”, for example “free returns within 15 days and doorstep pickup”.', group: 'Policies', compute: (s) => saleReturns(s).phrase },
  { name: 'freeDeliveryFrom', label: 'Free standard delivery from', description: 'The order value from which standard delivery is free, after any discount, for example ₹999.', group: 'Policies', compute: (s) => formatINR(s.policies.freeDeliveryFrom) },
  { name: 'deliveryFee', label: 'Standard delivery fee', description: 'The fee for standard delivery on orders below the free delivery amount, for example ₹79.', group: 'Policies', compute: (s) => formatINR(s.policies.standardFee) },
  { name: 'freeDeliveryPromise', label: 'Free delivery wording', description: 'A phrase to start a sentence, for example “Free delivery on orders of ₹999 or more”, or “Free delivery across India” when standard delivery is free on every order.', group: 'Policies', compute: (s) => freeDeliveryPhrase(s.policies) },
  { name: 'freeDelivery', label: 'Free delivery wording, within a sentence', description: 'The same phrase for the middle of a sentence, for example “free delivery on orders of ₹999 or more”, or “free delivery across India”.', group: 'Policies', compute: (s) => freeDeliveryPhrase(s.policies).replace(/^F/, 'f') },
  { name: 'deliveryCharges', label: 'Delivery charges wording', description: 'A phrase to complete “Standard delivery is …”, for example “free on orders of ₹999 or more, and ₹79 below that”, or “free on every order” when there is no delivery fee.', group: 'Policies', compute: (s) => deliveryChargesPhrase(s.policies) },
  { name: 'expressFee', label: 'Express delivery fee', description: 'The fee for next-day express delivery, when it is offered, for example ₹149, or ₹149 (free on orders of ₹2,999 or more) when larger orders have free express delivery.', group: 'Policies', express: true, compute: (s) => expressChargePhrase(s.policies) },
  { name: 'expressCutoff', label: 'Express cut-off time', description: 'Express orders placed before this time are dispatched the same day, for example 1 pm.', group: 'Policies', express: true, compute: (s) => hourLabel(s.policies.expressCutoffHour) },
  {
    name: 'paymentMethods',
    label: 'Payment methods',
    description: 'A phrase to complete “You can pay by …”, for example “UPI, credit or debit card, net banking or cash on delivery”. It lists only the methods you offer.',
    group: 'Policies',
    compute: (s) => payByPhrase(s.policies),
  },
  {
    name: 'cardsListed',
    label: 'Cards, in a list',
    description: 'For a list of payment methods, for example “Credit and debit cards: RuPay, Visa, Mastercard and American Express”. It names the cards in the footer’s payment methods.',
    group: 'Policies',
    compute: (s) => cardsListed(s.menus.footer.acceptedPayments),
  },
  { name: 'upiMax', label: 'Maximum UPI payment', description: 'The maximum payment accepted by UPI, for example ₹1,00,000.', group: 'Policies', compute: (s) => formatINR(s.policies.upiMaxPerTransaction) },
  { name: 'codMax', label: 'Maximum cash on delivery order', description: 'The maximum order value for cash on delivery, for example ₹3,000. It includes delivery, but not the cash on delivery fee.', group: 'Policies', compute: (s) => formatINR(s.policies.codMaxOrder) },
  { name: 'codFee', label: 'Cash on delivery fee', description: 'The fee added to cash on delivery orders, for example ₹49.', group: 'Policies', compute: (s) => formatINR(s.policies.codFee) },
  {
    name: 'cashOnDelivery',
    label: 'Cash on delivery wording',
    description: 'A phrase to start a sentence, for example “Cash on delivery is available on orders up to ₹3,000, for a fee of ₹49”, or “Cash on delivery is available on orders up to ₹3,000, free of charge” when there is no fee.',
    group: 'Policies',
    compute: (s) => cashOnDeliveryPhrase(s.policies),
  },
  {
    name: 'cashOnDeliveryListed',
    label: 'Cash on delivery, in a list',
    description: 'For a list of payment methods, for example “Cash on delivery, on orders up to ₹3,000, for a fee of ₹49”.',
    group: 'Policies',
    compute: (s) => cashOnDeliveryListed(s.policies),
  },
  { name: 'maxPerItem', label: 'Maximum quantity of one item', description: 'The maximum quantity of one item in an order, for example 5.', group: 'Policies', compute: (s) => String(s.policies.maxPerItem) },
  {
    name: 'businessInvoice',
    label: 'Business invoice wording',
    description: 'Sentences that explain how to add a GSTIN at checkout, or that business invoices are not available while the GSTIN field is off.',
    group: 'Policies',
    compute: (s) =>
      s.policies.gstinOn
        ? 'For a business invoice, enter your GSTIN at checkout before you pay, and use the business name and address as the billing address. A GSTIN cannot be added to an invoice after it has been issued.'
        : 'Invoices with a business GSTIN are currently unavailable.',
  },

  {
    name: 'howToCancel',
    label: 'How to cancel an order',
    description: 'Sentences on how a customer cancels an order: with customer care, or in the account and in Track an order while customers can cancel online.',
    group: 'Policies',
    link: true,
    compute: (s) =>
      s.policies.customerCancelOn
        ? 'You can cancel an order online until it is packed, in your [account](/account) or in [Track an order](/track). After that, please call or message customer care as soon as possible.'
        : 'To cancel, please call or message customer care as soon as possible.',
  },

  // Service promises
  { name: 'returnCheckDays', label: 'Days to check a return', description: 'The number of working days to check a returned item after we receive it.', group: 'Service promises', compute: (s) => String(s.policies.promises.returnCheckDays) },
  { name: 'refundWindow', label: 'Refund time to cards and banks', description: 'How long a refund to a card or bank account takes, for example 5 to 7 working days.', group: 'Service promises', compute: (s) => s.policies.promises.refundWindow },
  { name: 'fastRefundWindow', label: 'Refund time to UPI', description: 'How long a refund by UPI takes, for example 3 working days.', group: 'Service promises', compute: (s) => s.policies.promises.fastRefundWindow },
  { name: 'refundPlace', label: 'Where refunds are made', description: 'To complete “Refunds are made to …”: “your original payment method”, or “a UPI ID or bank account in your name” while cash on delivery is the only payment method.', group: 'Service promises', phrase: true, compute: (s) => refundPlace(offeredMethods(s.policies)) },
  { name: 'refundTimes', label: 'Refund times by payment method', description: 'Both refund times, to complete “The refund reaches you …”, for example “within 3 working days for UPI and within 5 to 7 working days for cards and net banking”. When both are the same, the time is given once.', group: 'Service promises', phrase: true, compute: (s) => refundWithin(onlyCash(offeredMethods(s.policies)) ? 'account' : 'either', s.policies.promises) },
  { name: 'codRefundTimes', label: 'Refund times for cash on delivery', description: 'How soon a refund for a cash on delivery order arrives, to start a sentence, for example “Within 3 working days to a UPI ID, or within 5 to 7 working days to a bank account”.', group: 'Service promises', compute: codRefundTimes },
  { name: 'whatsappReply', label: 'WhatsApp reply time', description: 'How soon we reply on WhatsApp, for example within one hour during opening hours.', group: 'Service promises', whatsapp: true, phrase: true, compute: (s) => s.policies.promises.whatsappReply },
  { name: 'emailReply', label: 'Email reply time', description: 'How soon we reply to emails, for example within one working day.', group: 'Service promises', phrase: true, compute: (s) => s.policies.promises.emailReply },

  { name: 'pickupDates', label: 'Pickup dates', description: 'The dates customers can choose from, for example “the next three working days”.', group: 'Service promises', pickup: true, compute: pickupDates },
  { name: 'pickupHours', label: 'Pickup hours', description: 'When the courier collects returns, for example between 10 am and 6 pm.', group: 'Service promises', pickup: true, phrase: true, compute: (s) => s.policies.promises.pickupHours },
  { name: 'selfShipCap', label: 'Courier charge reimbursed', description: 'The maximum amount we reimburse when a customer sends a return by courier, for example ₹500.', group: 'Service promises', compute: (s) => formatINR(s.policies.promises.selfShipCap) },
  { name: 'damageReportHours', label: 'Hours to report damage', description: 'The number of hours after delivery within which a damaged, faulty or incorrect item can be reported.', group: 'Service promises', compute: (s) => String(s.policies.promises.damageReportHours) },
  { name: 'faultMonths', label: 'Months defects are covered', description: 'The number of months after delivery during which an item with a manufacturing defect is replaced or refunded.', group: 'Service promises', compute: (s) => String(s.policies.promises.faultMonths) },

  { name: 'deliveryAttempts', label: 'Delivery attempts', description: 'The number of times the courier attempts delivery before the parcel is returned to us.', group: 'Service promises', compute: (s) => String(s.policies.promises.deliveryAttempts) },
  { name: 'missedDelivery', label: 'If no one is available', description: 'To complete “If no one is available to receive the parcel, …”: when the courier attempts delivery again, and after how many attempts the parcel is returned to us, or “it will be returned to us” when there is only one attempt.', group: 'Service promises', compute: missedDelivery },
  { name: 'accessibilityReplyDays', label: 'Days to reply about accessibility', description: 'The number of working days to reply to an accessibility report.', group: 'Service promises', compute: (s) => String(s.policies.promises.accessibilityReplyDays) },
  { name: 'inactiveAccountYears', label: 'Years before an inactive account is deleted', description: 'The number of years without a sign-in or an order after which an account is deleted.', group: 'Service promises', compute: (s) => String(s.policies.promises.inactiveAccountYears) },

  // Delivery
  { name: 'carrier', label: 'Courier', description: 'The first courier in your list, used for most orders.', group: 'Delivery', compute: (s) => usualCourier(s.delivery) },
  { name: 'couriers', label: 'All couriers', description: 'Every courier that is turned on, for example Delhivery and Blue Dart.', group: 'Delivery', compute: (s) => listed(couriersOn(s.delivery), 'and') },
  {
    name: 'deliveryCodeSent',
    label: 'Delivery code wording',
    description: 'The sentence that says who sends the delivery code: the shop when the order is dispatched, or the courier.',
    group: 'Delivery',
    compute: (s) =>
      s.delivery.deliveryCode === 'none'
        ? 'A delivery code is not needed.'
        : s.delivery.deliveryCode === 'courier'
          ? 'The courier may send a delivery code to the mobile number on the order.'
          : 'When your order is dispatched, we will send you a delivery code.',
  },
  { name: 'dispatchTime', label: 'Dispatch time', description: 'A phrase to complete “Orders are dispatched …”, for example “on the next working day” or “within 3 working days”.', group: 'Delivery', compute: (s) => dispatchPhrase(s.delivery) },
  { name: 'dispatchDays', label: 'Working days', description: 'The days on which orders are dispatched, for example Monday to Saturday.', group: 'Delivery', compute: (s) => weekdaysPhrase(s.delivery.dispatchDays) },
  { name: 'courierDays', label: 'Delivery days', description: 'The days on which the courier delivers and collects returns, for example Monday to Saturday.', group: 'Delivery', compute: (s) => weekdaysPhrase(s.delivery.courierDays) },
  { name: 'expressCities', label: 'Express cities', description: 'The cities covered by the express PIN codes, for example Mumbai, Delhi NCR and Bengaluru. They have their own standard delivery time, and express delivery when it is offered.', group: 'Delivery', compute: (s) => s.delivery.expressCities },
  {
    name: 'homeStateArea',
    label: 'Home state after the express cities',
    description: 'The home state in a list that begins with the express cities: “Rest of Maharashtra” when one of them lies in it, otherwise the name of the state alone.',
    group: 'Delivery',
    compute: (s) => sentenceCase((homeStateBeside(s) ?? homeState(s)).replace(/^the rest of /, 'rest of ')),
  },
  { name: 'standardDaysMetro', label: 'Days to the express cities', description: 'The number of working days for standard delivery to the express cities.', group: 'Delivery', compute: (s) => String(s.delivery.standardDays.metro) },
  { name: 'standardDaysSameState', label: 'Days within the home state', description: 'The number of working days for standard delivery within the home state.', group: 'Delivery', compute: (s) => String(s.delivery.standardDays.sameState) },
  { name: 'standardDaysRest', label: 'Days to the rest of India', description: 'The number of working days for standard delivery to the rest of India.', group: 'Delivery', compute: (s) => String(s.delivery.standardDays.rest) },
  { name: 'standardDaysRemote', label: 'Days to remote areas', description: 'The maximum number of working days for standard delivery to remote areas.', group: 'Delivery', compute: (s) => String(s.delivery.standardDays.remote) },
  {
    name: 'standardTimes',
    label: 'Standard delivery times',
    description: 'The standard delivery times in one phrase, for example “3 working days to Mumbai, Delhi NCR, Bengaluru and the rest of Maharashtra, 5 to the rest of India”.',
    group: 'Delivery',
    compute: (s) => standardTimesPhrase(s.delivery.standardDays, s.delivery.expressCities, homeStateBeside(s)),
  },
] as const satisfies readonly FactDefinition[]

export type FactName = (typeof FACTS)[number]['name']

/** A value for every fact, as text. */
export type FactValues = Record<FactName, string>

export const FACT_NAMES: readonly FactName[] = FACTS.map((f) => f.name)
const KNOWN = new Set<string>(FACT_NAMES)

export function isFactName(name: string): name is FactName {
  return KNOWN.has(name)
}

export function factDefinition(name: string): FactDefinition | undefined {
  return (FACTS as readonly FactDefinition[]).find((f) => f.name === name)
}

/** Every fact's value from the settings. */
export function factValues(settings: SiteSettings): FactValues {
  return Object.fromEntries(FACTS.map((f) => [f.name, (f as FactDefinition).compute(settings)])) as FactValues
}

/** Each fact as its own token ("{{returnDays}}"): building the starting content with these stores the facts, not their values. */
export const tokenFacts: FactValues = Object.fromEntries(FACT_NAMES.map((name) => [name, `{{${name}}}`])) as FactValues

/** The facts' values with the starting settings: what the shop showed before the office managed it. */
export const startingFacts: FactValues = factValues(startingSettings)

/** A fact in text: {{returnDays}} (spaces inside the braces are allowed). */
const TOKEN = /\{\{\s*([a-zA-Z][a-zA-Z0-9]*)\s*\}\}/g

/**
 * A fact with the unit written after it, where it counts something: "{{returnCheckDays}} working
 * days", "**{{damageReportHours}}** hours’ notice". Words are stored with the unit in the plural, as
 * most numbers need it, and read in the singular while the number is 1.
 */
const COUNTING = new RegExp(
  `${TOKEN.source}(?:([*_]*\\s+(?:(?:working|business|calendar|full|unsuccessful|failed|delivery)\\s+)*[*_]*(?:day|hour|month|year|attempt|time|item|piece))s(?![\\p{L}\\p{N}])(['’]?))?`,
  'giu',
)

/** The facts written for the middle of a sentence, and where a text or a sentence of it begins (in bold or italics too). */
const PHRASES = new Set<string>(FACTS.filter((f) => (f as FactDefinition).phrase).map((f) => f.name))
const OPENS = /(?:^|[.!?]\s+|\n)[*_]*$/

/** The text with each fact replaced by its value, and the unit after a number that is 1 in the singular. A name that is not a fact is left as written. */
export function withFacts(text: string, values: FactValues): string {
  if (!text.includes('{{')) return text
  return text.replace(COUNTING, (written, name: string, unit: string | undefined, apostrophe: string | undefined, at: number) => {
    if (!isFactName(name)) return written
    const value = PHRASES.has(name) && OPENS.test(text.slice(0, at)) ? sentenceCase(values[name]) : values[name]
    if (!unit) return value
    return value === '1' ? `${value}${unit}${apostrophe ? `${apostrophe}s` : ''}` : `${value}${unit}s${apostrophe}`
  })
}

/** Every string in a document (objects and arrays, however deep) with its facts replaced. */
export function resolveFacts<T>(value: T, values: FactValues): T {
  if (typeof value === 'string') return withFacts(value, values) as T
  if (Array.isArray(value)) return value.map((item) => resolveFacts(item, values)) as T
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveFacts(item, values)])) as T
  }
  return value
}

/** The fact names written in a text, in order, each once. */
export function factsIn(text: string): string[] {
  return [...new Set([...text.matchAll(TOKEN)].map((m) => m[1]!))]
}

/** Names written as facts that are not facts ("{{returnDay}}"): refused when saving. */
export function unknownFacts(text: string): string[] {
  return factsIn(text).filter((name) => !isFactName(name))
}

/** Braces that do not make a fact ("{{return days}}", "{returnDays}", a lone "}}"). */
export function strayBraces(text: string): boolean {
  return /\{\{|\}\}/.test(text.replace(TOKEN, ''))
}

/**
 * The problem with the facts written inside a link's address, read before they are filled in, or
 * null. Only a fact that is an address of its own ({{whatsappHref}}, {{phoneHref}}) may be part of
 * one, and an email address straight after "mailto:" (mailto:{{email}}): their settings are
 * checked, so the link keeps its kind whatever they say. Any other fact could later move a link
 * checked when it was saved: "/{{season}}" reads /about with the season "about", and another site
 * once the season is "/other.example". A name that is not a fact is left to `unknownFacts`.
 */
export function addressFactsProblem(href: string): string | null {
  for (const match of href.matchAll(TOKEN)) {
    const definition = factDefinition(match[1]!)
    if (!definition || definition.address === 'href') continue
    if (definition.address === 'mailto') {
      if (href.slice(0, match.index).trimStart().toLowerCase() === 'mailto:') continue
      return `“${definition.label}” can only be used in an address directly after mailto:, for example mailto:{{${definition.name}}}.`
    }
    return `“${definition.label}” cannot be part of an address. Enter the address in full, or insert “Telephone link address” or “WhatsApp link address” from Settings.`
  }
  return null
}

/** "{{returnDays}}" for a fact name, as the facts menu inserts it. */
export function factToken(name: FactName): string {
  return `{{${name}}}`
}

/**
 * The settings groups whose words may hold facts: the announcement, the menus and the standard wording. The other
 * groups are what facts are worked out from, so they hold none (the office refuses them there),
 * but for the store's words for search engines (STORE_PATHS_WITH_FACTS).
 */
export const GROUPS_WITH_FACTS: readonly SettingsGroup[] = ['announcement', 'menus', 'words']

/** The store details that may hold facts: the title and description for search engines, which no fact is worked out from. */
export const STORE_PATHS_WITH_FACTS = ['description', 'titleLine', 'oneSide'] as const

/** The services that the shop's words leave out while it does not offer them. */
export interface WordsOffered {
  whatsapp: boolean
  pickup: boolean
}

const wordsOffered = (settings: SiteSettings): WordsOffered => ({ whatsapp: offersWhatsapp(settings), pickup: settings.policies.returnsBy === 'pickup' })

/** Stored words with their facts filled in, and without the services that are not offered (./whatsapp.ts, ./pickup.ts). */
export function wordsFilled<T>(value: T, values: FactValues, offered: WordsOffered): T {
  const filled = resolveFacts(offered.pickup ? value : withoutPickup(value), values)
  return offered.whatsapp ? filled : withoutWhatsapp(filled, values.phoneHref)
}

/** Stored words as the shop shows them, from its settings. Every read of the shop and every preview in the office goes through it. */
export function wordsOnShop<T>(value: T, settings: SiteSettings, values: FactValues = factValues(settings)): T {
  return wordsFilled(value, values, wordsOffered(settings))
}

/** The settings as the shop uses them: the facts in the announcement, the menus, the standard wording and the store's words for search engines filled in, and the links kept hidden left out. */
export function settingsWithFacts(settings: SiteSettings, values: FactValues = factValues(settings)): SiteSettings {
  const resolved = { ...settings }
  for (const group of GROUPS_WITH_FACTS) (resolved as Record<SettingsGroup, unknown>)[group] = wordsOnShop(settings[group], settings, values)
  for (const path of STORE_PATHS_WITH_FACTS) resolved.store = { ...resolved.store, [path]: wordsOnShop(settings.store[path], settings, values) }
  return { ...resolved, menus: menusOnShop(resolved.menus) }
}

/** The same from the facts an editor has: those of a service that is not offered are not offered either. */
export function offeredIn(facts: readonly FactOption[]): WordsOffered {
  const offered = (name: FactName) => facts.some((fact) => fact.name === name && fact.offered)
  return { whatsapp: offered('whatsappHref'), pickup: offered('doorstepPickup') }
}

/** A fact as the facts menu lists it: what it is called, when to use it and its value now. */
export interface FactOption {
  name: FactName
  label: string
  description: string
  group: FactGroup
  /** The value with the settings on the shop now. */
  value: string
  /** Written as a link. */
  link: boolean
  /**
   * Offered in the facts menu. An express fact is not while express delivery is switched off, nor a
   * WhatsApp or pickup one while the shop does not offer that; each keeps its value all the same, so
   * words already written with it still read. A fact whose setting is empty (the CIN) is not until it
   * has a value.
   */
  offered: boolean
}

/** The facts menu's list, with each fact's value from `values`; the express, WhatsApp and pickup facts are offered only while the shop offers them. */
export function factOptions(values: FactValues, { expressOn = true, whatsappOn = true, pickupOn = true }: { expressOn?: boolean; whatsappOn?: boolean; pickupOn?: boolean } = {}): FactOption[] {
  return (FACTS as readonly FactDefinition[]).map((f) => ({
    name: f.name as FactName,
    label: f.label,
    description: f.description,
    group: f.group,
    value: values[f.name as FactName],
    link: Boolean(f.link),
    offered: (expressOn || !f.express) && (whatsappOn || !f.whatsapp) && (pickupOn || !f.pickup) && (!f.whenSet || values[f.name as FactName] !== ''),
  }))
}
