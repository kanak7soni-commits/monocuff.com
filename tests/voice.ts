/**
 * monocuff's voice as rules a test can check (design/MONOCUFF.md §2.5, §8; design/DESIGN.md §13),
 * shared by the guard on the starting words (tests/unit/starting-words.test.ts) and the guard on the
 * rendered pages (tests/e2e/voice.spec.ts), so both refuse the same words.
 */

/** What the voice never uses (MONOCUFF.md §2.5; the working rules add luxury, bespoke and artisanal). */
export const HYPE = /\b(elevat(e|es|ed|ing)|curated|timeless|premium|must-haves?|steals?|hurry|luxur(y|ious)|bespoke|artisanal)\b/i

/**
 * The services monocuff does not offer (MONOCUFF.md §5, §8): fittings, alterations and repairs, an
 * atelier, careers, gift cards, gift wrap and gift notes, a gifting season or Diwali band, EMI and a
 * client advisor ("Client services" is Customer care). "Unaltered" and "altered" describe a return's
 * condition, and a gift is something a customer may buy or return: neither is a service.
 */
export const NOT_OFFERED =
  /\b(fittings?|alterations?|repair(s|ed|ing)?|atelier|careers?|gift ?cards?|gift ?wrap(ping|ped)?|gift notes?|gifting|diwali|client advisors?|client services|book a fitting)\b|\bEMI\b|no-cost/i

/**
 * The shop monocuff was made from (Tenter) and what it sold: coats, knitwear, gloves and their
 * cloths and places. monocuff sells men's shirts in cotton and linen, made in India (MONOCUFF.md §1,
 * §4), so none of these belongs in a customer's words.
 */
export const OLD_SHOP =
  /\b(tenter|(over)?coats?|trench|knitwear|knits?|jumpers?|cardigans?|gloves?|loden|flannel|cashmere|merino|lambswool|wool|tweed|pinafores?|guimar(ã|a)es|biella)\b/i

/** "Free" is the word for anything without a charge, in price cells and prose (MONOCUFF.md §2.5, §8). */
export const COMPLIMENTARY = /\bcomplimentary\b/i

/** An exclamation mark ending a word, as text shows it (not "!=" or a "!" inside an address). */
export const EXCLAMATION = /\w!(\s|$)/

/** Each rule by the name a failure shows. */
export const VOICE_RULES: [RegExp, string][] = [
  [EXCLAMATION, 'exclamation mark'],
  [COMPLIMENTARY, 'Free, not complimentary'],
  [NOT_OFFERED, 'a service monocuff does not offer'],
  [HYPE, 'a hype word the voice avoids'],
  [OLD_SHOP, 'the old shop’s products or places'],
]

/** The names of the rules a piece of text breaks; empty when it reads in the voice. */
export function voiceProblems(text: string): string[] {
  return VOICE_RULES.filter(([pattern]) => pattern.test(text)).map(([, rule]) => rule)
}
