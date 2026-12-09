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
import { formatINR } from '@/lib/money'
import { store } from '@/theme/store'
import { sellerStateName, telHref, whatsappHref, type SettingsGroup, type SiteSettings } from './settings'
import { startingSettings } from './starting-settings'

export type FactGroup = 'Store' | 'Shop' | 'Contact' | 'Policies' | 'Service promises' | 'Delivery'

export interface FactDefinition {
  name: string
  /** What editors see in the facts menu: "Days to return". */
  label: string
  /** When to use it, in a sentence. */
  description: string
  group: FactGroup
  /** An amount in rupees: never in a title, heading, quote or journal text (the house serif has no ₹). */
  amount?: boolean
  /** Written as a link ([label](address)): use it where a link may go. */
  link?: boolean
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

/** [3, 6] → "3 or 6" */
function orList(values: readonly number[]): string {
  return values.length < 2 ? values.join('') : `${values.slice(0, -1).join(', ')} or ${values.at(-1)}`
}

const homeState = (s: SiteSettings) => sellerStateName(s.contact.gstin) ?? 'the home state'

/**
 * "3 working days to Mumbai, Delhi NCR, Bengaluru and the rest of Maharashtra, 5 to the rest of
 * India": one phrase when the express cities and the home state take as long, two otherwise.
 */
function standardTimes(s: SiteSettings): string {
  const days = s.delivery.standardDays
  const cities = s.delivery.expressCities
  return days.metro === days.sameState
    ? `${days.metro} working days to ${cities.replace(' and ', ', ')} and the rest of ${homeState(s)}, ${days.rest} to the rest of India`
    : `${days.metro} working days to ${cities}, ${days.sameState} to the rest of ${homeState(s)}, ${days.rest} to the rest of India`
}

const mailLink = (email: string) => `[${email}](mailto:${email})`

/** Who the shop sells to, as the sides open now say it (SIDES.md §12.3): "women and men", "women" or "men". */
function sidesPhrase(s: SiteSettings): string {
  const { women, men } = s.sides
  return women && men ? 'women and men' : men ? 'men' : 'women'
}

/** "women’s and men’s clothing", "women’s clothing" or "men’s clothing" (SIDES.md §12.3). */
function clothingPhrase(s: SiteSettings): string {
  const { women, men } = s.sides
  return women && men ? 'women’s and men’s clothing' : men ? 'men’s clothing' : 'women’s clothing'
}

export const FACTS = [
  // Store
  { name: 'name', label: 'Store name', description: 'The store’s name as customers read it.', group: 'Store', compute: (s) => s.store.name },
  { name: 'season', label: 'Season', description: 'The season on sale now, for example Winter 2026.', group: 'Store', compute: (s) => s.store.season },

  // The shop: follows Women and Men being open (SIDES.md §12.3)
  { name: 'sidesPhrase', label: 'Who we dress', description: 'Who the shop sells to now: women and men, or only women or only men while one side is closed. For example: Clothes for women and men, made in Portugal.', group: 'Shop', compute: sidesPhrase },
  { name: 'clothingPhrase', label: 'What we sell', description: 'Women’s and men’s clothing, or only one of them while one side is closed. For example: We make women’s and men’s clothing for winter and travel.', group: 'Shop', compute: clothingPhrase },

  // Contact and legal
  { name: 'legalName', label: 'Legal name', description: 'The company’s registered name, for terms and invoices.', group: 'Contact', compute: (s) => s.contact.legalName },
  { name: 'registeredOffice', label: 'Registered office', description: 'The company’s registered address.', group: 'Contact', compute: (s) => s.contact.registeredOffice },
  { name: 'gstin', label: 'GSTIN', description: 'The company’s GST number.', group: 'Contact', compute: (s) => s.contact.gstin },
  { name: 'homeState', label: 'Home state', description: 'The state the store is registered in, from the GSTIN.', group: 'Contact', compute: homeState },
  { name: 'phone', label: 'Telephone number', description: 'Client services’ number, as written.', group: 'Contact', compute: (s) => s.contact.clientServices.phone },
  { name: 'phoneHref', label: 'Telephone address', description: 'The address a call link opens, for [Call us](…).', group: 'Contact', address: 'href', compute: (s) => telHref(s.contact.clientServices.phone) },
  { name: 'phoneLink', label: 'Telephone link', description: 'The number as a link that starts a call.', group: 'Contact', link: true, compute: (s) => `[${s.contact.clientServices.phone}](${telHref(s.contact.clientServices.phone)})` },
  { name: 'whatsappHref', label: 'WhatsApp address', description: 'The address a WhatsApp link opens, for [WhatsApp](…).', group: 'Contact', address: 'href', compute: (s) => whatsappHref(s.contact.clientServices.phone) },
  { name: 'email', label: 'Email address', description: 'Client services’ email address, as written.', group: 'Contact', address: 'mailto', compute: (s) => s.contact.clientServices.email },
  { name: 'emailLink', label: 'Email link', description: 'The email address as a link that opens an email.', group: 'Contact', link: true, compute: (s) => mailLink(s.contact.clientServices.email) },
  { name: 'hours', label: 'Opening hours', description: 'When client services answer, for example Monday to Saturday, 10 am to 7 pm IST.', group: 'Contact', compute: (s) => s.contact.clientServices.hours },
  { name: 'atelierName', label: 'Atelier’s name', description: 'The atelier as it is called on the site.', group: 'Contact', compute: (s) => s.contact.atelier.name },
  { name: 'atelierAddress', label: 'Atelier’s address', description: 'The atelier’s full address with its PIN code.', group: 'Contact', compute: (s) => s.contact.atelier.address },
  { name: 'atelierShortAddress', label: 'Atelier’s short address', description: 'The atelier’s address without the PIN code.', group: 'Contact', compute: (s) => s.contact.atelier.shortAddress },
  { name: 'atelierArea', label: 'Atelier’s area', description: 'Where the atelier is, for “at our atelier in …”.', group: 'Contact', compute: (s) => s.contact.atelier.area },
  { name: 'atelierCity', label: 'Atelier’s city', description: 'The atelier’s city, for “our … atelier”.', group: 'Contact', compute: (s) => s.contact.atelier.city },
  { name: 'grievanceName', label: 'Grievance Officer', description: 'The Grievance Officer’s name.', group: 'Contact', compute: (s) => s.contact.grievanceOfficer.name },
  { name: 'grievanceEmailLink', label: 'Grievance Officer’s email link', description: 'The Grievance Officer’s email address as a link.', group: 'Contact', link: true, compute: (s) => mailLink(s.contact.grievanceOfficer.email) },
  { name: 'grievancePhoneLink', label: 'Grievance Officer’s telephone link', description: 'The Grievance Officer’s number as a link that starts a call.', group: 'Contact', link: true, compute: (s) => `[${s.contact.grievanceOfficer.phone}](${telHref(s.contact.grievanceOfficer.phone)})` },
  { name: 'sessionCookie', label: 'Bag and sign-in cookie', description: 'The name of the cookie that keeps the bag and sign-in (fixed by the site).', group: 'Contact', compute: () => store.storageKeys.session },
  { name: 'sideCookie', label: 'Women or Men cookie', description: 'The name of the cookie that remembers Women or Men (fixed by the site).', group: 'Contact', compute: () => store.storageKeys.side },

  // Policies
  { name: 'returnDays', label: 'Days to return', description: 'How many days after delivery an item can be returned.', group: 'Policies', compute: (s) => String(s.policies.returnDays) },
  { name: 'alterationDays', label: 'Days for free alterations', description: 'How many days after delivery sleeve and hem alterations are complimentary.', group: 'Policies', compute: (s) => String(s.policies.alterationDays) },
  { name: 'expressFee', label: 'Express delivery fee', description: 'The price of next-day express delivery.', group: 'Policies', amount: true, compute: (s) => formatINR(s.policies.expressFee) },
  { name: 'expressCutoff', label: 'Express cut-off time', description: 'Orders placed before this time go out the same day by express, for example 1 pm.', group: 'Policies', compute: (s) => hourLabel(s.policies.expressCutoffHour) },
  { name: 'upiMax', label: 'UPI limit', description: 'The largest payment by UPI.', group: 'Policies', amount: true, compute: (s) => formatINR(s.policies.upiMaxPerTransaction) },
  { name: 'codMax', label: 'Cash on delivery limit', description: 'The largest order paid in cash on delivery.', group: 'Policies', amount: true, compute: (s) => formatINR(s.policies.codMaxOrder) },
  { name: 'giftCardFrom', label: 'Smallest gift card', description: 'The smallest gift card on sale.', group: 'Policies', amount: true, compute: (s) => formatINR(s.policies.giftCardFrom) },
  { name: 'emiMin', label: 'Smallest order for EMI', description: 'The smallest order that can be paid by EMI.', group: 'Policies', amount: true, compute: (s) => formatINR(s.policies.emiMinOrder) },
  { name: 'emiNoCostMonths', label: 'No-cost EMI months', description: 'The no-cost EMI lengths, for example 3 or 6.', group: 'Policies', compute: (s) => orList(s.policies.emiNoCostMonths) },
  { name: 'emiInterestMonths', label: 'EMI months with interest', description: 'The EMI lengths with interest, for example 9 or 12.', group: 'Policies', compute: (s) => orList(s.policies.emiInterestMonths) },
  { name: 'emiInterestRate', label: 'EMI interest rate', description: 'The yearly interest on longer EMI, for example 15%.', group: 'Policies', compute: (s) => `${Math.round(s.policies.emiAnnualInterestRate * 1000) / 10}%` },

  // Service promises
  { name: 'noCostEmiBanks', label: 'Banks offering no-cost EMI', description: 'The banks whose cards offer no-cost EMI.', group: 'Service promises', compute: (s) => s.policies.promises.noCostEmiBanks },
  { name: 'returnCheckDays', label: 'Days to check a return', description: 'Working days to check a returned item once it reaches us.', group: 'Service promises', compute: (s) => String(s.policies.promises.returnCheckDays) },
  { name: 'refundWindow', label: 'Refund time', description: 'How long a refund to a card or bank takes, for example 5 to 7 working days.', group: 'Service promises', compute: (s) => s.policies.promises.refundWindow },
  { name: 'fastRefundWindow', label: 'Refund time to UPI and gift cards', description: 'How long a refund to UPI or a gift card takes, for example 3 working days.', group: 'Service promises', compute: (s) => s.policies.promises.fastRefundWindow },
  { name: 'whatsappReply', label: 'WhatsApp reply time', description: 'How soon we reply on WhatsApp, for example within the hour during opening times.', group: 'Service promises', compute: (s) => s.policies.promises.whatsappReply },
  { name: 'emailReply', label: 'Email reply time', description: 'How soon we reply to an email, for example within one working day.', group: 'Service promises', compute: (s) => s.policies.promises.emailReply },
  { name: 'giftNoteCharacters', label: 'Gift note length', description: 'How many characters a gift note can have.', group: 'Service promises', compute: (s) => String(s.policies.promises.giftNoteCharacters) },
  { name: 'pickupHours', label: 'Pickup hours', description: 'When couriers collect returns, for example between 10 am and 6 pm.', group: 'Service promises', compute: (s) => s.policies.promises.pickupHours },
  { name: 'selfShipCap', label: 'Courier charge we repay', description: 'The most we repay for sending a return yourself.', group: 'Service promises', amount: true, compute: (s) => formatINR(s.policies.promises.selfShipCap) },
  { name: 'damageReportHours', label: 'Hours to report damage', description: 'How many hours after delivery damage or a wrong item can be reported.', group: 'Service promises', compute: (s) => String(s.policies.promises.damageReportHours) },
  { name: 'faultMonths', label: 'Months faults are covered', description: 'How many months after delivery a fault in the making is repaired, replaced or refunded.', group: 'Service promises', compute: (s) => String(s.policies.promises.faultMonths) },
  { name: 'giftCardValidityMonths', label: 'Months a gift card lasts', description: 'How many months a gift card can be spent.', group: 'Service promises', compute: (s) => String(s.policies.promises.giftCardValidityMonths) },
  { name: 'alterationTurnaround', label: 'Alteration time', description: 'How long an alteration takes, for example seven working days.', group: 'Service promises', compute: (s) => s.policies.promises.alterationTurnaround },
  { name: 'fittingLength', label: 'Length of a fitting', description: 'How long a fitting takes, for example about half an hour.', group: 'Service promises', compute: (s) => s.policies.promises.fittingLength },
  { name: 'deliveryAttempts', label: 'Delivery attempts', description: 'How many times the courier tries to deliver.', group: 'Service promises', compute: (s) => String(s.policies.promises.deliveryAttempts) },
  { name: 'careersEmail', label: 'Careers email address', description: 'Where job applications go.', group: 'Service promises', address: 'mailto', compute: (s) => s.policies.promises.careersEmail },
  { name: 'accessibilityReplyDays', label: 'Days to reply about accessibility', description: 'Working days to answer an accessibility report.', group: 'Service promises', compute: (s) => String(s.policies.promises.accessibilityReplyDays) },
  { name: 'inactiveAccountYears', label: 'Years before an unused account is deleted', description: 'Years without a sign-in or order before an account is deleted.', group: 'Service promises', compute: (s) => String(s.policies.promises.inactiveAccountYears) },

  // Delivery
  { name: 'carrier', label: 'Courier', description: 'The courier that delivers and collects returns.', group: 'Delivery', compute: (s) => s.delivery.carrier },
  { name: 'expressCities', label: 'Express cities', description: 'The cities with next-day express delivery, for example Mumbai, Delhi NCR and Bengaluru.', group: 'Delivery', compute: (s) => s.delivery.expressCities },
  { name: 'standardDaysMetro', label: 'Days to the express cities', description: 'Working days for standard delivery to the express cities.', group: 'Delivery', compute: (s) => String(s.delivery.standardDays.metro) },
  { name: 'standardDaysSameState', label: 'Days within the home state', description: 'Working days for standard delivery within the home state.', group: 'Delivery', compute: (s) => String(s.delivery.standardDays.sameState) },
  { name: 'standardDaysRest', label: 'Days to the rest of India', description: 'Working days for standard delivery to the rest of India.', group: 'Delivery', compute: (s) => String(s.delivery.standardDays.rest) },
  { name: 'standardDaysRemote', label: 'Days to remote areas', description: 'Working days at most for standard delivery to remote areas.', group: 'Delivery', compute: (s) => String(s.delivery.standardDays.remote) },
  {
    name: 'standardTimes',
    label: 'Standard delivery times',
    description: 'The delivery times in one phrase, for example 3 working days to Mumbai, Delhi NCR, Bengaluru and the rest of Maharashtra, 5 to the rest of India.',
    group: 'Delivery',
    compute: standardTimes,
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

/** The text with each fact replaced by its value. A name that is not a fact is left as written. */
export function withFacts(text: string, values: FactValues): string {
  if (!text.includes('{{')) return text
  return text.replace(TOKEN, (token, name: string) => (isFactName(name) ? values[name] : token))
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
 * one, and an email address straight after "mailto:" (mailto:{{careersEmail}}): their settings are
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
      return `“${definition.label}” can be part of an address only straight after mailto:, as in mailto:{{${definition.name}}}.`
    }
    return `“${definition.label}” cannot be part of an address: a change to it would move the link without a check. Write the address in full, or use the telephone or WhatsApp address.`
  }
  return null
}

/** "{{returnDays}}" for a fact name, as the facts menu inserts it. */
export function factToken(name: FactName): string {
  return `{{${name}}}`
}

/**
 * The settings groups whose words may hold facts: the announcement and the menus. The other
 * groups are what facts are worked out from, so they hold none (the office refuses them there).
 */
export const GROUPS_WITH_FACTS: readonly SettingsGroup[] = ['announcement', 'menus']

/** The settings as the shop uses them: the facts in the announcement and the menus filled in. */
export function settingsWithFacts(settings: SiteSettings, values: FactValues = factValues(settings)): SiteSettings {
  const resolved = { ...settings }
  for (const group of GROUPS_WITH_FACTS) (resolved as Record<SettingsGroup, unknown>)[group] = resolveFacts(settings[group], values)
  return resolved
}

/** A fact as the facts menu lists it: what it is called, when to use it and its value now. */
export interface FactOption {
  name: FactName
  label: string
  description: string
  group: FactGroup
  /** The value with the settings on the shop now. */
  value: string
  /** An amount in rupees (never in the house typeface). */
  amount: boolean
  /** Written as a link. */
  link: boolean
}

/** The facts menu's list, with each fact's value from `values`. */
export function factOptions(values: FactValues): FactOption[] {
  return (FACTS as readonly FactDefinition[]).map((f) => ({
    name: f.name as FactName,
    label: f.label,
    description: f.description,
    group: f.group,
    value: values[f.name as FactName],
    amount: Boolean(f.amount),
    link: Boolean(f.link),
  }))
}
