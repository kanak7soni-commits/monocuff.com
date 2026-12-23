/**
 * The site's words while customers send their returns themselves (Settings, Policies, How items are
 * returned). The pages are written for a shop whose courier collects a return at the door, so what
 * they say of doorstep pickup is left out as they are drawn (./left-out.ts):
 *
 * - ", with doorstep pickup" and ", and choose a date for {{doorstepPickup}}" go, and the rest of
 *   the sentence stays;
 * - any other sentence about it is left out, as is a question, a heading or a row named after it.
 *
 * Paragraphs that say more about a pickup, or about sending a parcel, are marked instead (`offered`
 * "pickup" and "customerSends", src/content/types.ts). Read before the facts are filled in, as the
 * pickup hours alone name no pickup. Pure.
 */

import { eachSentence, leaveOut } from './left-out'

const FACT = String.raw`\{\{\s*doorstepPickup\s*\}\}`
const PICKUP = String.raw`(?:${FACT}|(?:free )?doorstep (?:pickup|collection)s?\b)`
/** "The courier will bring the return label"; "The courier will check the tags at pickup". */
const AT_THE_DOOR = String.raw`\bcouriers? (?:will |can )?brings? (?:the|a|your) (?:return )?label|\bat (?:the |your )?pickup\b`
const MENTIONS = new RegExp(String.raw`${PICKUP}|\{\{\s*pickup(?:Hours|Dates)\s*\}\}|\bpickup dates?\b|${AT_THE_DOOR}`, 'i')

/** ", with free doorstep pickup where available"; ", and choose a date for {{doorstepPickup}}". */
const CLAUSE = new RegExp(String.raw`,?(?: and)? (?:with|including|choose a (?:pickup )?date for) ${PICKUP}(?: where (?:it is )?available)?`, 'gi')
/** Not the subject of what follows ("… and doorstep pickup is free"). */
const ENDS = String.raw`(?! (?:is|are|has|have|can|will|may|was)\b)`
/** "free delivery, free returns and doorstep pickup" → "free delivery and free returns"; "free returns and doorstep pickup" → "free returns". */
const LAST_OF_MANY = new RegExp(String.raw`, ([^,;:.]+),? and ${PICKUP}${ENDS}`, 'gi')
const LAST_OF_TWO = new RegExp(String.raw`,? and ${PICKUP}${ENDS}`, 'gi')

function sentenceWithout(sentence: string): string {
  if (!MENTIONS.test(sentence)) return sentence
  const left = sentence.replace(CLAUSE, '').replace(LAST_OF_MANY, ' and $1').replace(LAST_OF_TWO, '')
  return MENTIONS.test(left) ? '' : left
}

export function textWithoutPickup(text: string): string {
  return MENTIONS.test(text) ? eachSentence(text, sentenceWithout) : text
}

/** A document without doorstep pickup, its facts not filled in yet. */
export function withoutPickup<T>(value: T): T {
  return leaveOut(value, { mentions: MENTIONS, without: textWithoutPickup })
}
