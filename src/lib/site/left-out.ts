/**
 * How the shop leaves something it does not offer out of its words: WhatsApp (./whatsapp.ts) and
 * doorstep pickup (./pickup.ts). The pages, stories and menus are written for a shop that offers
 * both, and the owner may have written more; instead of asking them to edit every page, the words
 * about it are left out as the shop draws them, and the stored words come back whole when it is
 * offered again. Each of the two says which words are about it and what is left of a sentence
 * without them; here is what becomes of a text, a list and a page around those words. Pure.
 */

export interface LeftOut {
  /** Words that are about it. */
  mentions: RegExp
  /** A text without it. */
  without: (text: string) => string
  /** The addresses that open it, whose links go too. */
  opens?: RegExp
}

/** Running text, sentence by sentence and line by line: one of which nothing is left goes, with the question it answered ("Need help? WhatsApp us."). */
export function eachSentence(text: string, without: (sentence: string) => string): string {
  return text
    .split(/(\s*[\r\n]\s*|(?<=[.!?][”’)]?)\s+)/)
    .reduce<string[]>((out, part, index) => {
      // Sentences at even places, the space or line break between two at odd ones: a sentence left out takes the one before it along.
      if (index % 2) return [...out, part]
      const left = without(part)
      if (left || !part) return [...out, left]
      return out.at(-2)?.endsWith('?') ? out.slice(0, -3) : out.slice(0, -1)
    }, [])
    .join('')
    .trim()
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)

/** An item of a list that is about it and nothing else: a link that opens it, a contact row, a question, a table row named after it. */
function isAbout(item: unknown, { mentions, opens }: LeftOut): boolean {
  const named = (value: unknown) => typeof value === 'string' && mentions.test(value)
  if (Array.isArray(item)) return named(item[0])
  if (!isObject(item)) return false
  if (typeof item.href === 'string') return Boolean(opens?.test(item.href)) || named(item.label) || named(item.name)
  if (Array.isArray(item.cells)) return named(item.cells[0])
  return named(item.term) || named(item.question)
}

/** Whether nothing is left of a list's item once its words are left out: an empty point, paragraph, answer, list or table, or a contact row without its words. */
function emptied(before: unknown, after: unknown): boolean {
  if (typeof after === 'string') return after === '' && before !== ''
  if (!isObject(after) || !isObject(before)) return false
  // A section with a heading of its own stands without its text, never without its heading.
  if (typeof after.heading === 'string') return after.heading === '' && before.heading !== ''
  // (A page in a list keeps its place without its description for search engines.)
  return ['text', 'answer', 'items', 'rows', 'links', ...(typeof after.term === 'string' ? ['description'] : [])].some((key) => {
    const [was, is] = [before[key], after[key]]
    return typeof is === 'string' ? is === '' && was !== '' : Array.isArray(is) && is.length === 0 && Array.isArray(was) && was.length > 0
  })
}

/** Values that are addresses or keys, not words. */
const NOT_WORDS = new Set(['href', 'src', 'slug', 'id', 'type', 'query', 'category', 'readNext'])

/**
 * A document (a page, a story, the menus, the announcement, a home page) without it. A link of its
 * own (not in a list) that opens it is left with an empty address and label, which the places that
 * draw one take as no link.
 */
export function leaveOut<T>(value: T, service: LeftOut): T {
  const walk = (item: unknown, key?: string): unknown => {
    if (typeof item === 'string') return key && NOT_WORDS.has(key) ? item : service.without(item)
    if (Array.isArray(item)) {
      return item.flatMap((entry) => {
        if (isAbout(entry, service)) return []
        const left = walk(entry)
        return emptied(entry, left) ? [] : [left]
      })
    }
    if (isObject(item)) {
      if (typeof item.href === 'string' && service.opens?.test(item.href)) return { ...item, label: '', href: '' }
      return Object.fromEntries(Object.entries(item).map(([name, entry]) => [name, walk(entry, name)]))
    }
    return item
  }
  return walk(value) as T
}
