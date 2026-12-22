/**
 * The site's words while the shop does not offer WhatsApp (Settings, Contact and legal). The pages,
 * stories and menus are written for a shop that does ("Chat with us on WhatsApp or call …"), and the
 * owner may have written more; instead of asking them to edit every page, the shop's reads leave
 * WhatsApp out when the words are drawn, and the stored words come back whole when it is offered
 * again:
 *
 * - in a list of ways to reach the shop, WhatsApp goes and the list closes up ("by phone, on
 *   WhatsApp or by email" reads "by phone or by email");
 * - a chat link inside a sentence becomes a link to call ("If you are unsure of your size, call us
 *   and …");
 * - any other sentence that mentions WhatsApp is left out, with the question it answers ("Need help?");
 * - a menu link, button, contact row, question, social page or table row about WhatsApp is left out
 *   whole, and so is a section, page or story with a title about it.
 *
 * So no page can promise it, whatever the sentence. Pure, and unit tested against every word of the
 * starting content and sentences like those an owner writes.
 */

/** An address that opens WhatsApp: a chat (wa.me, api.whatsapp.com), a group or a channel. */
const ADDRESS = String.raw`https?:\/\/(?:wa\.me|(?:[\w-]+\.)?whatsapp\.com)\/`
const CHAT = new RegExp(ADDRESS, 'i')
const MENTIONS = /whatsapp|wa\.me\//i

/** WhatsApp as one item of a list: "on WhatsApp", "[Chat with us on WhatsApp](https://wa.me/…)", "message us on [WhatsApp](…)". */
const LINK = String.raw`\[[^\]]*\]\(${ADDRESS}[^)]*\)`
const ITEM = String.raw`(?:(?:chat with|message|contact|write to|text|reach) us )?(?:(?:on|by|via|over|through) )?(?:${LINK}|WhatsApp)(?: us)?`
/** Not the subject of what follows ("… and WhatsApp is optional"). */
const ENDS = String.raw`(?![\w-])(?! (?:is|are|has|have|can|will|may|was|chats?|opens?)\b)`

/** What follows is another item of the list, not a clause of its own ("… and our team will help you"). */
const NOT_CLAUSE = String.raw`(?!(?:we|you|our|your|it|they|the|this|that|please|if)\b)`

/** ", on WhatsApp or by email" → " or by email"; ", on WhatsApp, by email" → ", by email". */
const MIDDLE_BEFORE_LAST = new RegExp(String.raw`, ${ITEM}${ENDS},? (or|and) ${NOT_CLAUSE}`, 'gi')
const MIDDLE = new RegExp(String.raw`, ${ITEM}${ENDS}, `, 'gi')
/** "SMS and WhatsApp messages": what both are, kept by the item before unless it is a word for several already ("emails"). */
const NOUN = String.raw`( (?:messages|updates|chats)\b)?`
const nounAfter = (item: string, noun = '') => (/[a-z]s$/.test(item) ? '' : noun)
/** "emails, SMS and WhatsApp" → "emails and SMS": the item before takes the place of the last. */
const LAST_OF_MANY = new RegExp(String.raw`, (${NOT_CLAUSE}(?:\[[^\]]*\]\([^)]*\)|[^,;:])+?),? (or|and) ${ITEM}${ENDS}${NOUN}`, 'i')
/** "by SMS or on WhatsApp" → "by SMS". */
const LAST_OF_TWO = new RegExp(String.raw`(\S+?),? (?:or|and) ${ITEM}${ENDS}${NOUN}`, 'gi')
/** Another way to reach the shop, as a sentence asks for it: "call us", "[email us](…)". */
const WAY = String.raw`(?:please )?(?:\[|(?:call|phone|ring|telephone|message|text|chat|e-?mail|write|contact|reach|send|speak|talk|ask|visit|whatsapp)\b)`
/** "[Chat with us on WhatsApp](…) or call …" → "Call …"; "Please WhatsApp or email us" → "Please email us". */
const FIRST = new RegExp(String.raw`(^|[,(] ?)(please )?(?:${ITEM}${ENDS},? (?:or|and) ${NOT_CLAUSE}|${LINK}, (?=${WAY}))`, 'gi')
/** "Call or WhatsApp us on …" → "Call us on …". */
const OR_WHATSAPP_US = /\b(call|phone|ring|telephone|message|text|e-?mail) (?:or|and) whatsapp us\b/gi
/** "Write to us on WhatsApp or at …" → "Write to us at …"; "on WhatsApp, by phone or by email" → "by phone or by email"; "by WhatsApp or email" → "by email". */
const FIRST_WAY = new RegExp(String.raw`(?<!,) (?:on|by|via|over|through) (?:${LINK}|WhatsApp)(?:,|,? (?:or|and)) (?=(?:on|by|via|over|through|at) )`, 'gi')
const FIRST_MEANS = new RegExp(String.raw` (on|by|via|over|through) (?:${LINK}|WhatsApp),? (?:or|and) (?=(e-?mail|SMS|phone|telephone|post|Instagram|Facebook|YouTube|Telegram|LinkedIn)\b(?! (?:us|our|the|care|me|\[|\+|\d|\S+@)))`, 'gi')
/** WhatsApp as a verb with something to send: ", and WhatsApp us the receipt" goes to the end of its sentence. */
const SEND = /,? (?:and|or|then|and then) (?:please )?whatsapp (?:us )?(?:your|the|a|an|it|them|our|this|that|these|photographs?|photos?|pictures?|details?)\b[^.!?;:]*/gi
/** ", replying STOP to any WhatsApp message from us," in a list of ways that goes on. */
const STEP = /, (?:by |via |through )?\w+ing\b[^,.;:]*whatsapp[^,.;:]*(?=, )/gi
/** A list that opens with a condition ("If your delivery date changes, …") is a sentence, not a list. */
const CONDITION = /^(?:if|when|while|once|as|because|since|for|to|in|at|with|after|before|during)\b/i
/** Where the condition ends and what to do begins: "If your parcel is late or damaged, |message us on WhatsApp or call us." */
const THEN = new RegExp(String.raw`^(.*?, )(${WAY}.*)$`, 'is')
const CHAT_LINK = new RegExp(String.raw`\[([^\]]*\b(?:chat|message|contact|talk|speak|write|ask|reach|text)\b[^\]]*)\]\(${ADDRESS}[^)]*\)`, 'gi')

const capital = (text: string) => text.replace(/^(\[?)(\p{Ll})/u, (_, bracket: string, letter: string) => bracket + letter.toUpperCase())

/** `opens`: the words begin a sentence, so what is left of them takes its capital letter. */
function sentenceWithout(sentence: string, callHref: string, opens = true): string {
  if (!MENTIONS.test(sentence)) return sentence
  const [, condition, then] = (CONDITION.test(sentence) && THEN.exec(sentence)) || []
  if (condition && then && !MENTIONS.test(condition)) {
    // The comma after a condition separates no list: what to do is a sentence of its own.
    const left = sentenceWithout(then, callHref, false)
    return left && condition + left
  }
  let out = sentence.replace(STEP, '').replace(OR_WHATSAPP_US, '$1 us').replace(SEND, '').replace(MIDDLE_BEFORE_LAST, ' $1 ').replace(MIDDLE, ', ')
  if (!CONDITION.test(out)) out = out.replace(LAST_OF_MANY, (_, item: string, conjunction: string, noun?: string) => ` ${conjunction} ${item}${nounAfter(item, noun)}`)
  out = out.replace(FIRST_WAY, ' ').replace(FIRST_MEANS, (_, preposition: string) => (/^o/i.test(preposition) ? ' by ' : ` ${preposition} `))
  out = out.replace(FIRST, (_, before: string, please: string | undefined) => before + (please ?? '')).replace(LAST_OF_TWO, (_, item: string, noun?: string) => item + nounAfter(item, noun))
  out = out.replace(CHAT_LINK, (_, label: string) => `[${/^\p{Lu}/u.test(label) ? 'Call' : 'call'} us](${callHref})`)
  if (MENTIONS.test(out)) return ''
  return opens && out !== sentence && /^\p{Lu}/u.test(sentence.replace(/^\[/, '')) ? capital(out) : out
}

/** Running text without WhatsApp; the calls it asked for on WhatsApp go to `callHref` (the telephone's address). */
export function textWithoutWhatsapp(text: string, callHref: string): string {
  if (!MENTIONS.test(text)) return text
  return text
    .split(/(?<=[.!?][”’)]?)(\s+)/)
    .reduce<string[]>((out, part, index) => {
      // Sentences at even places, the space between two at odd ones: a sentence left out takes its space with it.
      if (index % 2) return [...out, part]
      const left = sentenceWithout(part, callHref)
      if (left || !part) return [...out, left]
      // The question it answered goes with it ("Need help? WhatsApp us.").
      return out.at(-2)?.endsWith('?') ? out.slice(0, -3) : out.slice(0, -1)
    }, [])
    .join('')
    .trim()
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
const mentions = (value: unknown) => typeof value === 'string' && MENTIONS.test(value)

/** An item of a list that is about WhatsApp and nothing else: a link to a chat, a contact row, a question, a table row named after it. */
function aboutWhatsapp(item: unknown): boolean {
  if (Array.isArray(item)) return mentions(item[0])
  if (!isObject(item)) return false
  if (typeof item.href === 'string') return CHAT.test(item.href) || mentions(item.label) || mentions(item.name)
  if (Array.isArray(item.cells)) return mentions(item.cells[0])
  return mentions(item.term) || mentions(item.question)
}

/** What a list's item holds once its words are left out: nothing for an empty point, paragraph, list or table. */
function emptied(before: unknown, after: unknown): boolean {
  if (typeof after === 'string') return after === '' && before !== ''
  if (!isObject(after) || !isObject(before)) return false
  // A section with a heading of its own stands without its text, never without its heading.
  if (typeof after.heading === 'string') return after.heading === '' && before.heading !== ''
  return ['text', 'items', 'rows', 'links'].some((key) => {
    const [was, is] = [before[key], after[key]]
    return typeof is === 'string' ? is === '' && was !== '' : Array.isArray(is) && is.length === 0 && Array.isArray(was) && was.length > 0
  })
}

/** Values that are addresses or keys, not words. */
const NOT_WORDS = new Set(['href', 'src', 'slug', 'id', 'type', 'query', 'category', 'readNext'])

/**
 * A document (a page, a story, the menus, the announcement, a home page) without WhatsApp, its
 * facts filled in already. A link of its own (not in a list) that opens a chat is left with an
 * empty address and label, which the places that draw one take as no link.
 */
export function withoutWhatsapp<T>(value: T, callHref: string): T {
  const walk = (item: unknown, key?: string): unknown => {
    if (typeof item === 'string') return key && NOT_WORDS.has(key) ? item : textWithoutWhatsapp(item, callHref)
    if (Array.isArray(item)) {
      return item.flatMap((entry) => {
        if (aboutWhatsapp(entry)) return []
        const left = walk(entry)
        return emptied(entry, left) ? [] : [left]
      })
    }
    if (isObject(item)) {
      if (typeof item.href === 'string' && CHAT.test(item.href)) return { ...item, label: '', href: '' }
      return Object.fromEntries(Object.entries(item).map(([name, entry]) => [name, walk(entry, name)]))
    }
    return item
  }
  return walk(value) as T
}
