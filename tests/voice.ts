/**
 * Stitchford's professional standard as rules a test can check (design/brand/voice.md;
 * design/STITCHFORD.md §2.5, §8; design/DESIGN.md §13), shared by the guard on the starting words (tests/unit/starting-words.test.ts) and the guard on the
 * rendered pages (tests/e2e/voice.spec.ts), so both refuse the same words.
 */

/** What the voice never uses (STITCHFORD.md §2.5; the working rules add luxury, bespoke and artisanal). */
export const HYPE = /\b(elevat(e|es|ed|ing)|curated|timeless|premium|must-haves?|steals?|hurry|luxur(y|ious)|bespoke|artisanal)\b/i

/**
 * The services Stitchford does not offer (STITCHFORD.md §5, §8): fittings, alterations and repairs, an
 * atelier, careers, gift cards, gift wrap and gift notes, a gifting season or Diwali band, EMI and a
 * client advisor ("Client services" is Customer care). "Unaltered" and "altered" describe a return's
 * condition, and a gift is something a customer may buy or return: neither is a service.
 */
export const NOT_OFFERED =
  /\b(fittings?|alterations?|repair(s|ed|ing)?|atelier|careers?|gift ?cards?|gift ?wrap(ping|ped)?|gift notes?|gifting|diwali|client advisors?|client services|book a fitting)\b|\bEMI\b|no-cost/i

/**
 * The shop Stitchford was made from (Tenter) and what it sold: coats, knitwear, gloves and their
 * fabrics and places. Stitchford sells men's shirts, and T-shirts once the owner shows them, in cotton and
 * linen, made in India (STITCHFORD.md §1, §4), so none of these belongs in a customer's words.
 */
export const OLD_SHOP =
  /\b(tenter|(over)?coats?|trench|knitwear|knits?|jumpers?|cardigans?|gloves?|loden|flannel|cashmere|merino|lambswool|wool|tweed|pinafores?|guimar(ã|a)es|biella)\b/i

/** What the shop was called until 21 December 2026 (STITCHFORD.md §1): no customer or member of staff reads it now. */
export const FORMER_NAME = /mono[ -]?cuff/i

/** "Free" is the word for anything without a charge, in price cells and prose (STITCHFORD.md §2.5, §8). */
export const COMPLIMENTARY = /\bcomplimentary\b/i

/**
 * Remarks a professional shop does not make (design/brand/voice.md): boasting of what it leaves out,
 * chatty fillers, odd yardsticks and clothes with a life of their own.
 */
export const REMARKS =
  /\b(nothing (else|more|in between)|only (make|makes|sell|sells)|no two (look )?alike|its own way|without a vest|wears like|at the moment|just now|leaves? us|whenever you like|it happens)\b/i

/** The material is fabric wherever a customer reads (DESIGN.md §13). */
export const CLOTH = /\bcloths?\b/i

/** An order is dispatched and a customer pays for delivery (DESIGN.md §13): never shipped, nor shipping. */
export const SHIPPED = /\bshipp(ed|ing)\b/i

/** Two codes, two names: the courier asks for the delivery code; a one-time code signs a customer in. */
export const DELIVERY_CODE = /\bone-time delivery codes?\b/i

/** Written in full: "cannot", "we will" (design/brand/voice.md). A possessive ("Stitchford’s") is not a contraction. */
export const CONTRACTION = /\b\w+(n[’']t|[’'](re|ve|ll|d))\b/i

/** An exclamation mark ending a word, as text shows it (not "!=" or a "!" inside an address). */
export const EXCLAMATION = /\w!(\s|$)/

/** Each rule by the name a failure shows. */
export const VOICE_RULES: [RegExp, string][] = [
  [EXCLAMATION, 'exclamation mark'],
  [COMPLIMENTARY, 'Free, not complimentary'],
  [NOT_OFFERED, 'a service Stitchford does not offer'],
  [HYPE, 'a hype word the voice avoids'],
  [OLD_SHOP, 'the old shop’s products or places'],
  [FORMER_NAME, 'the shop’s former name'],
  [REMARKS, 'a remark a professional shop does not make'],
  [CLOTH, 'Fabric, not cloth'],
  [SHIPPED, 'dispatched and delivery, not shipped and shipping'],
  [DELIVERY_CODE, 'a delivery code, not a one-time one'],
  [CONTRACTION, 'a contraction'],
]

/** The names of the rules a piece of text breaks; empty when it reads in the voice. */
export function voiceProblems(text: string): string[] {
  return VOICE_RULES.filter(([pattern]) => pattern.test(text)).map(([, rule]) => rule)
}
