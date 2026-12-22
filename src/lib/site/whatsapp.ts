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
 * - any other sentence that mentions WhatsApp is left out;
 * - a menu link, button, contact row, question or table row about WhatsApp is left out whole.
 *
 * So no page can promise it, whatever the sentence. Pure, and unit tested against every word of the
 * starting content.
 */

const CHAT = /https:\/\/wa\.me\//i
const MENTIONS = /whatsapp|wa\.me\//i

/** WhatsApp as one item of a list: "on WhatsApp", "[Chat with us on WhatsApp](https://wa.me/…)", "message us on [WhatsApp](…)". */
const LINK = String.raw`\[[^\]]*\]\(https:\/\/wa\.me\/[^)]*\)`
const ITEM = String.raw`(?:(?:chat with|message|contact|write to|text|reach) us )?(?:(?:on|by|via|over|through) )?(?:${LINK}|WhatsApp)(?: us)?`
/** Not the subject of what follows ("… and WhatsApp is optional"). */
const ENDS = String.raw`(?![\w-])(?! (?:is|are|has|have|can|will|may|was|chats?|opens?)\b)`

/** What follows is another item of the list, not a clause of its own ("… and our team will help you"). */
const NOT_CLAUSE = String.raw`(?!(?:we|you|our|your|it|they|the|this|that|please|if)\b)`

/** ", on WhatsApp or by email" → " or by email"; ", on WhatsApp, by email" → ", by email". */
const MIDDLE_BEFORE_LAST = new RegExp(String.raw`, ${ITEM}${ENDS},? (or|and) ${NOT_CLAUSE}`, 'gi')
const MIDDLE = new RegExp(String.raw`, ${ITEM}${ENDS}, `, 'gi')
/** "emails, SMS and WhatsApp" → "emails and SMS": the item before takes the place of the last. */
const LAST_OF_MANY = new RegExp(String.raw`, (${NOT_CLAUSE}(?:\[[^\]]*\]\([^)]*\)|[^,;:])+?),? (or|and) ${ITEM}${ENDS}`, 'i')
/** "by SMS or on WhatsApp" → "by SMS". */
const LAST_OF_TWO = new RegExp(String.raw`,? (?:or|and) ${ITEM}${ENDS}`, 'gi')
/** "[Chat with us on WhatsApp](…) or call …" → "Call …"; "WhatsApp or email us" → "Email us". */
const FIRST = new RegExp(String.raw`(^|[,(] ?)(?:${ITEM}${ENDS},? (?:or|and) |${LINK}, )${NOT_CLAUSE}`, 'gi')
/** ", replying STOP to any WhatsApp message from us," in a list of ways that goes on. */
const STEP = /, (?:by |via |through )?\w+ing\b[^,.;:]*whatsapp[^,.;:]*(?=, )/gi
/** A list that opens with a condition ("If your delivery date changes, …") is a sentence, not a list. */
const CONDITION = /^(?:if|when|while|once|as|because|since|for|to|in|at|with|after|before|during)\b/i
const CHAT_LINK = new RegExp(String.raw`\[([^\]]*\b(?:chat|message|contact|talk|speak|write|ask|reach|text)\b[^\]]*)\]\(https:\/\/wa\.me\/[^)]*\)`, 'gi')

const capital = (text: string) => text.replace(/^(\[?)(\p{Ll})/u, (_, bracket: string, letter: string) => bracket + letter.toUpperCase())

function sentenceWithout(sentence: string, callHref: string): string {
  if (!MENTIONS.test(sentence)) return sentence
  let out = sentence.replace(STEP, '').replace(MIDDLE_BEFORE_LAST, ' $1 ').replace(MIDDLE, ', ')
  if (!CONDITION.test(out)) out = out.replace(LAST_OF_MANY, ' $2 $1')
  out = out.replace(FIRST, '$1').replace(LAST_OF_TWO, '')
  out = out.replace(CHAT_LINK, (_, label: string) => `[${/^\p{Lu}/u.test(label) ? 'Call' : 'call'} us](${callHref})`)
  if (MENTIONS.test(out)) return ''
  return out === sentence || !/^\p{Lu}/u.test(sentence.replace(/^\[/, '')) ? out : capital(out)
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
      return left || !part ? [...out, left] : [...out.slice(0, -1)]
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
  if (typeof item.href === 'string') return CHAT.test(item.href) || mentions(item.label)
  if (Array.isArray(item.cells)) return mentions(item.cells[0])
  return mentions(item.term) || mentions(item.question)
}

/** What a list's item holds once its words are left out: nothing for an empty point, paragraph, list or table. */
function emptied(before: unknown, after: unknown): boolean {
  if (typeof after === 'string') return after === '' && before !== ''
  if (!isObject(after) || !isObject(before)) return false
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
