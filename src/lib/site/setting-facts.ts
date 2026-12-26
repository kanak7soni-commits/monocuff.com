/**
 * Which facts follow a setting: change the return window and {{returnDays}} changes; change the
 * express cities or the days to them and {{expressCities}}, {{standardDaysMetro}} and
 * {{standardTimes}} change. The office's settings screens list, under each value, the stored pages,
 * stories and documents whose words use one of those facts ("Pages that use this value"), so an owner
 * sees what a change will reach before saving it.
 *
 * Worked out rather than listed: each setting is changed a little (a number also to 0) and the
 * facts whose values move are the ones that follow it, so a fact added to src/lib/site/facts.ts is
 * covered without touching this file. Pure.
 */

import type { PayMethodSetting } from '@/lib/pay-methods'
import { getIn, setIn } from './edit'
import { FACT_NAMES, factDefinition, factValues, type FactName } from './facts'
import { DELIVERY_CODES, RETURN_WAYS, type SettingsGroup, type SiteSettings } from './settings'
import { startingSettings } from './starting-settings'

/**
 * A value a little different from `value`, of the same kind. Text changes at both ends and gains
 * digits, so facts worked out from part of it (the GST state from the GSTIN's first two digits, the
 * call link from the telephone's digits) change too.
 */
function nudged(value: unknown): unknown {
  if (typeof value === 'number') return Number.isInteger(value) ? value + 1 : value + 0.01
  // A day: another one.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value === '2001-01-01' ? '2002-01-01' : '2001-01-01'
  if (typeof value === 'string') return `9${value} 9 and more`
  if (typeof value === 'boolean') return !value
  if (Array.isArray(value)) {
    // Weekdays: one of them fewer, or the next day when there is only one.
    if (value.every((v) => typeof v === 'number')) return value.length > 1 ? value.slice(1) : [((value[0] ?? 0) + 1) % 7]
    // The couriers: each under another name. The ways to pay: each switched the other way.
    if (value.some((v) => v && typeof v === 'object' && 'trackingUrl' in v)) return value.map((v) => ({ ...v, name: `9${v.name}` }))
    if (value.some((v) => v && typeof v === 'object' && 'on' in v)) return value.map((v) => ({ ...v, on: !v.on }))
    return [...value, '999999']
  }
  return value
}

/**
 * The settings that say whether a service is offered. The facts about it keep their values whatever
 * the setting says (words already written still read), but whether those words are true follows it:
 * switching express off is when the pages that state it need changing (STITCHFORD.md §5). WhatsApp
 * and doorstep pickup the shop leaves out of the words itself (./whatsapp.ts, ./pickup.ts).
 */
const SERVICES: Record<string, 'express' | 'whatsapp' | 'pickup'> = { 'policies.expressOn': 'express', 'contact.whatsapp.on': 'whatsapp', 'policies.returnsBy': 'pickup' }

/**
 * The facts whose value follows one setting, by its group and path ("policies", "returnDays";
 * "contact", "clientServices.phone"), in the facts menu's order.
 */
export function factsFollowing(group: SettingsGroup, path: string, settings: SiteSettings = startingSettings): FactName[] {
  const current = getIn(settings[group], path)
  if (current === undefined) return []
  const before = factValues(settings)
  // A number is also set to 0: the phrases that word the free-delivery rule change only there
  // ("Free delivery across India" once the fee or the threshold is ₹0).
  const changes =
    path === 'deliveryCode'
      ? DELIVERY_CODES.filter((kind) => kind !== current)
      : path === 'returnsBy'
        ? RETURN_WAYS.filter((way) => way !== current)
        : path === 'clothingGst.next'
          ? [current ? null : { from: '2027-04-01', limit: 1_000_00, lowRate: 6, highRate: 12 }]
          : path === 'payMethods'
            ? // Also cash on delivery alone: refunds are then made elsewhere.
              [nudged(current), (current as PayMethodSetting[]).map((way) => ({ ...way, on: way.method === 'cod' }))]
            : path === 'expressPrefixes'
              ? // None: no express city lies in the home state any more.
                [[]]
              : current === null
                ? // An amount left empty: any amount.
                  [12_345_00]
                : typeof current === 'number' && current !== 0
                  ? [nudged(current), 0]
                  : [nudged(current)]
  const after = changes.map((value) => factValues({ ...settings, [group]: setIn(settings[group], path, value) } as SiteSettings))
  const about = SERVICES[`${group}.${path}`]
  return FACT_NAMES.filter((name) => after.some((values) => values[name] !== before[name]) || (about && factDefinition(name)?.[about]))
}
