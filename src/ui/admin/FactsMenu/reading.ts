/**
 * How the shop reads words that hold facts ({{returnDays}}) or links ([Orders & returns](/account)),
 * for the line under an office field: staff see the words as customers will, next to what they
 * type. Pure, so the editors and the unit tests share it.
 */

import { plainText } from '@/content/text'
import { withFacts, wordsFilled, type FactOption, type FactValues, type WordsOffered } from '@/lib/site/facts'

/** Whether the words hold a fact or a link, so the shop shows them differently from how they are typed. */
export function readsDifferently(text: string): boolean {
  return text.includes('{{') || text.includes('](')
}

/** The plain words, their line breaks kept and any other run of spaces made one. */
const tidy = (text: string) => plainText(text).replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').trim()

const EVERYTHING: WordsOffered = { whatsapp: true, pickup: true }

/**
 * The words as the shop shows them, facts filled in, links as their words, and without a service it does not offer
 * (doorstep pickup while customers send their returns); null when they read as typed. In longer words only the
 * sentences that read differently are given ("… Free returns within 15 days. …"), so the line stays short; all that is
 * shown, where a sentence is left out; and "" where nothing is.
 */
export function shopReading(text: string, values: FactValues, offered: WordsOffered = EVERYTHING, max = 240): string | null {
  const shown = (words: string) => tidy(wordsFilled(words, values, offered))
  const sentences = text
    .trim()
    .split(/(?<=[.?!])\s+/)
    .map((sentence) => ({ words: shown(sentence), differs: readsDifferently(sentence) || shown(sentence) !== tidy(sentence) }))
  const different = sentences.filter((sentence) => sentence.differs)
  if (!different.length) return null
  let reading = shown(text)
  if (different.length < sentences.length && different.every((sentence) => sentence.words)) {
    reading = different.map((sentence) => sentence.words).join(' … ')
    if (!sentences[0]!.differs) reading = `… ${reading}`
    if (!sentences.at(-1)!.differs) reading = `${reading} …`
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
  return `Shown as: ${withFacts(value, values)}`
}

/** The line under a field of words: "Shown as: …", or null when the words read as typed. */
export function onTheShop(text: string, values: FactValues, offered?: WordsOffered): string | null {
  const reading = shopReading(text, values, offered)
  if (reading === null) return null
  return reading ? `Shown as: ${reading}` : 'Not shown in the shop at present, as it describes a service that is not offered.'
}
