/**
 * Words typed in an editor, put back into their document as others have saved it since. An editor
 * holds a whole document (the home page, a page's sections, the menus), so putting back all that was
 * on its screen would undo everything a colleague has published in the meantime: only what was
 * changed there goes back, and the rest stays as it is now. Where both changed the same words, the
 * ones being put back stand. Pure: KeptWords (src/ui/admin/DraftBar) is its one user.
 */

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const keysOf = (...values: Record<string, unknown>[]) => [...new Set(values.flatMap((value) => Object.keys(value)))]

/** The same words, whatever the order of the fields; a field without a value is one left out. */
export function sameWords(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => sameWords(item, b[i]))
  return isObject(a) && isObject(b) && keysOf(a, b).every((key) => sameWords(a[key], b[key]))
}

/** What was typed (`mine`) on the document as it was then (`base`), put into the document as it is now. */
export function rejoin<T>(base: T, mine: T, now: T): T {
  return joined(base, mine, now) as T
}

function joined(base: unknown, mine: unknown, now: unknown): unknown {
  if (sameWords(mine, base) || sameWords(mine, now)) return now
  if (sameWords(now, base)) return mine
  if (Array.isArray(mine) && Array.isArray(now)) return joinedLists(Array.isArray(base) ? base : [], mine, now)
  // Two kinds of section have no words in common to join.
  if (isObject(mine) && isObject(now) && mine.type === now.type) return joinedFields(isObject(base) ? base : {}, mine, now)
  return mine
}

/** What a photograph's and a link's other words are about. */
const ABOUT = ['src', 'href']

function joinedFields(base: Record<string, unknown>, mine: Record<string, unknown>, now: Record<string, unknown>): Record<string, unknown> {
  // Another photograph or another page chosen since, and not here: the words both changed go with it.
  const replaced = ABOUT.some((key) => !sameWords(now[key], base[key]) && sameWords(mine[key], base[key]))
  const out: Record<string, unknown> = {}
  for (const key of keysOf(now, mine)) {
    const both = !sameWords(mine[key], base[key]) && !sameWords(now[key], base[key])
    const value = replaced && both && typeof now[key] !== 'object' ? now[key] : joined(base[key], mine[key], now[key])
    if (value !== undefined) out[key] = value
  }
  return out
}

/** The words in an item, for telling one that was rewritten from one that is new. */
function wordsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(wordsIn)
  if (isObject(value)) return Object.entries(value).flatMap(([key, field]) => (key === 'type' ? [] : wordsIn(field)))
  return value === undefined || value === null ? [] : (String(value).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])
}

interface Item {
  value: unknown
  words: string[]
}

const itemsOf = (list: readonly unknown[]): Item[] => list.map((value) => ({ value, words: wordsIn(value) }))
const alike = (a: unknown, b: unknown) => typeof a === typeof b && Array.isArray(a) === Array.isArray(b) && (!isObject(a) || !isObject(b) || a.type === b.type)

/** How much of their words two items share, from 0 to 1. */
function likeness(a: Item, b: Item): number {
  if (!a.words.length || !b.words.length) return 0
  const left = new Map<string, number>()
  for (const word of a.words) left.set(word, (left.get(word) ?? 0) + 1)
  let shared = 0
  for (const word of b.words) {
    const count = left.get(word) ?? 0
    if (count) shared += 1
    if (count) left.set(word, count - 1)
  }
  return (2 * shared) / (a.words.length + b.words.length)
}

/** An item in another place counts as moved, rather than one taken out and one put in, from this likeness. */
const MOVED = 0.7

/**
 * Which item of `before` each item of `after` is, as an index or null for a new one: the pairs in
 * the same order that agree best (the same item first, then a rewritten one), and items moved.
 */
function origins(before: Item[], after: Item[]): { at: (number | null)[]; moved: Set<number> } {
  const score = (b: Item, a: Item) => (sameWords(b.value, a.value) ? 5 : alike(b.value, a.value) ? 0.1 + likeness(b, a) : -1)
  // The best total of pairs among the first i items before and the first j after.
  const best: number[][] = [new Array<number>(after.length + 1).fill(0)]
  const scores = before.map((b) => after.map((a) => score(b, a)))
  for (let i = 1; i <= before.length; i++) {
    const row = [0]
    for (let j = 1; j <= after.length; j++) row.push(Math.max(best[i - 1]![j]!, row[j - 1]!, scores[i - 1]![j - 1]! > 0 ? best[i - 1]![j - 1]! + scores[i - 1]![j - 1]! : 0))
    best.push(row)
  }
  const at: (number | null)[] = after.map(() => null)
  const taken = new Set<number>()
  for (let i = before.length, j = after.length; i > 0 && j > 0; ) {
    if (best[i]![j] === best[i - 1]![j]) i -= 1
    else if (best[i]![j] === best[i]![j - 1]) j -= 1
    else {
      at[(j -= 1)] = i -= 1
      taken.add(i)
    }
  }
  const moved = new Set<number>()
  after.forEach((a, j) => {
    if (at[j] !== null) return
    const [found] = before
      .map((b, i) => ({ i, like: taken.has(i) || !alike(b.value, a.value) ? 0 : sameWords(b.value, a.value) ? 2 : likeness(b, a) }))
      .filter(({ like }) => like >= MOVED)
      .sort((x, y) => y.like - x.like)
    if (!found) return
    at[j] = found.i
    taken.add(found.i)
    moved.add(j)
  })
  return { at, moved }
}

const plain = (list: readonly unknown[]) => list.every((item) => typeof item !== 'object')

/**
 * A list both changed: the list as it is now, in its order, with the items changed here, those
 * added here after the item they followed, those moved here in their new place, and those taken out
 * here left out. An item one took out and the other rewrote stays, so no words are lost unseen.
 */
function joinedLists(base: unknown[], mine: unknown[], now: unknown[]): unknown[] {
  // The cells of a row, and any list of one length throughout: place by place.
  if (base.length === mine.length && base.length === now.length && inPlace(base, mine) && inPlace(base, now)) return now.map((item, i) => joined(base[i], mine[i], item))
  const [was, here, there] = [itemsOf(base), itemsOf(mine), itemsOf(now)]
  const [mineFrom, nowFrom] = [origins(was, here), origins(was, there)]
  const nowAt = new Map(nowFrom.at.flatMap((i, k) => (i === null ? [] : [[i, k] as const])))
  const mineAt = new Map(mineFrom.at.flatMap((i, j) => (i === null ? [] : [[i, j] as const])))

  /** The joined list, each item with its place in `mine`, or null for one that is not there. */
  const out: { value: unknown; j: number | null }[] = []
  now.forEach((item, k) => {
    const i = nowFrom.at[k]!
    if (i === null) {
      // Added since, and the same item here as well: once.
      const j = mine.findIndex((other, at) => mineFrom.at[at] === null && sameWords(other, item))
      return out.push({ value: item, j: j < 0 ? null : j })
    }
    const j = mineAt.get(i)
    if (j === undefined) return sameWords(item, base[i]) ? undefined : out.push({ value: item, j: null })
    if (!mineFrom.moved.has(j)) out.push({ value: joined(base[i], mine[j], item), j })
  })

  mine.forEach((item, j) => {
    if (out.some((placed) => placed.j === j)) return
    const i = mineFrom.at[j]!
    const k = i === null ? undefined : nowAt.get(i)
    // Taken out since, and only read or moved here.
    if (i !== null && k === undefined && sameWords(item, base[i])) return
    const value = i !== null && k !== undefined ? joined(base[i], item, now[k]) : item
    let before = -1
    for (let at = j - 1; at >= 0 && before < 0; at--) before = out.findIndex((placed) => placed.j === at)
    out.splice(before + 1, 0, { value, j })
  })
  const values = out.map(({ value }) => value)
  // Chosen products, sizes and filters are in their list once.
  const once = [mine, now].every((list) => plain(list) && new Set(list).size === list.length)
  return once ? values.filter((value, at) => values.indexOf(value) === at) : values
}

/** Whether a list still has its items in their places: none of them now stands in another's. */
function inPlace(base: unknown[], list: unknown[]): boolean {
  return list.every((item, at) => sameWords(item, base[at]) || (alike(item, base[at]) && !base.some((other, i) => i !== at && sameWords(item, other))))
}
