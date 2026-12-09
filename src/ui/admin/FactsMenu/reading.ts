/**
 * How the shop reads words that hold facts ({{alterationDays}}) or links ([Orders & returns](/account)),
 * for the line under an office field: staff see the words as customers will, next to what they
 * type. Pure, so the editors and the unit tests share it.
 */

import { plainText } from '@/content/text'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'

/** Whether the words hold a fact or a link, so the shop shows them differently from how they are typed. */
export function readsDifferently(text: string): boolean {
  return text.includes('{{') || text.includes('](')
}

const tidy = (text: string) => plainText(text).replace(/\s+/g, ' ').trim()

/**
 * The words as the shop shows them, facts filled in and links as their words; null when they read
 * as typed. In longer words only the sentences that hold a fact or a link are given ("… Free
 * alterations within 14 days. …"), so the line stays short.
 */
export function shopReading(text: string, values: FactValues, max = 240): string | null {
  if (!readsDifferently(text)) return null
  const sentences = text.trim().split(/(?<=[.?!])\s+/)
  const kept = sentences.map((sentence, index) => ({ sentence, index })).filter(({ sentence }) => readsDifferently(sentence))
  let reading = kept.length === sentences.length ? tidy(withFacts(text, values)) : kept.map(({ sentence }) => tidy(withFacts(sentence, values))).join(' … ')
  if (kept.length < sentences.length) {
    if (kept[0] && kept[0].index > 0) reading = `… ${reading}`
    const last = kept[kept.length - 1]
    if (last && last.index < sentences.length - 1) reading = `${reading} …`
  }
  return reading.length > max ? `${reading.slice(0, max - 1).trimEnd()}…` : reading
}

/**
 * A link's address written as a fact, in words: the fact's name and what it is now ("WhatsApp
 * address: https://wa.me/912269000418"), or the address with its facts filled in. Null for an
 * address without facts.
 */
export function addressReading(href: string, facts: readonly FactOption[]): string | null {
  const value = href.trim()
  if (!value.includes('{{')) return null
  const single = /^\{\{\s*([a-zA-Z][a-zA-Z0-9]*)\s*\}\}$/.exec(value)
  const fact = single ? facts.find((f) => f.name === single[1]) : undefined
  if (fact) return `${fact.label}: ${plainText(fact.value)}`
  const values = Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues
  return `On the shop: ${withFacts(value, values)}`
}

/** The line under a field of words: "On the shop: …", or null when the words read as typed. */
export function onTheShop(text: string, values: FactValues): string | null {
  const reading = shopReading(text, values)
  return reading ? `On the shop: ${reading}` : null
}
