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
  if (!isObject(mine) || !isObject(now) || mine.type !== now.type) return mine
  if (isTable(base) && isTable(mine) && isTable(now)) return joinedTables(base, mine, now)
  return joinedFields(isObject(base) ? base : {}, mine, now)
}

type Table = { head: unknown[]; rows: unknown[]; numeric?: unknown[] }
const isTable = (value: unknown): value is Table & Record<string, unknown> => isObject(value) && Array.isArray(value.head) && Array.isArray(value.rows)
const cellsOf = (row: unknown): unknown[] => (Array.isArray(row) ? row : isObject(row) && Array.isArray(row.cells) ? row.cells : [])

/** The columns of a table, known by their heading and by the words of their cells: one both renamed and moved is still the same. */
const columnsOf = ({ head, rows }: Table): Item[] => head.map((value, at) => ({ value, words: wordsIn([value, ...rows.map((row) => cellsOf(row)[at])]) }))

/**
 * A table under the columns both leave it with: one that somebody added is empty in the rows of the others, and one taken out
 * is in no row. Each version's cells follow its own columns, never one that only reads alike, and are then joined one by one
 * under theirs; a column only one of the two still has keeps its cells. Columns of figures are named in a table once one is.
 */
function joinedTables(base: Table, mine: Table, now: Table): unknown {
  const columns = placed(base.head, mine.head, now.head, [base, mine, now].map(columnsOf))
  const figures = [base, mine, now].some((table) => table.numeric)
  const under = (table: Table, whose: 'base' | 'mine' | 'now') => {
    // By column, without the blank ones.
    const cells = (row: unknown[]) =>
      Object.fromEntries(
        columns.flatMap((column, i) => {
          const at = whose === 'base' && (column.mine === null || column.now === null) ? null : column[whose]
          return at !== null && row[at] ? [[i, row[at]] as const] : []
        }),
      )
    const rows = table.rows.map((row) => (Array.isArray(row) ? { cells: cells(row) } : isObject(row) && Array.isArray(row.cells) ? { ...row, cells: cells(row.cells) } : row))
    return { rows, others: { ...table, rows: null, ...(figures ? { numeric: cells(table.numeric ?? []) } : {}) } }
  }
  const [was, here, there] = [under(base, 'base'), under(mine, 'mine'), under(now, 'now')]
  // A row is known by its cells under the columns that all three have: a column added since would make every row another.
  const shared = columns.flatMap((column, i) => (column.base === null || column.mine === null || column.now === null ? [] : [i]))
  const known = (row: unknown) => (isObject(row) && isObject(row.cells) ? { ...row, cells: shared.map((i) => (row.cells as Record<number, unknown>)[i] ?? '') } : row)
  const inOrder = (cells: unknown, blank: unknown) => columns.map((_, i) => (cells as Record<number, unknown>)[i] ?? blank)
  const rows = placed(was.rows, here.rows, there.rows, [was, here, there].map((version) => itemsOf(version.rows.map(known)))).map(({ value: row }) => {
    if (!isObject(row) || !isObject(row.cells)) return row
    const cells = inOrder(row.cells, '')
    return Object.keys(row).length === 1 ? cells : { ...row, cells }
  })
  const others: Record<string, unknown> = joinedFields(was.others, here.others, there.others)
  return { ...others, head: columns.map(({ value }) => value), rows, ...(figures ? { numeric: inOrder(others.numeric, false) } : {}) }
}

/** The photograph or the page that other fields are about: its size, and the words written for it. */
const ABOUT: Record<string, string> = { width: 'src', height: 'src', position: 'src', alt: 'src', title: 'src', caption: 'src', label: 'href', name: 'href', text: 'href' }

function joinedFields(base: Record<string, unknown>, mine: Record<string, unknown>, now: Record<string, unknown>): Record<string, unknown> {
  const changed = (value: Record<string, unknown>, key: string) => !sameWords(value[key], base[key])
  const field = (key: string): unknown => {
    const about = ABOUT[key]
    if (about && changed(now, about)) {
      // Another one chosen since, and not here: what both changed goes with it. By both: the one chosen here, as it is described here.
      if (!changed(mine, about) && changed(mine, key) && changed(now, key)) return now[key]
      if (changed(mine, about) && !sameWords(mine[about], now[about])) return mine[key]
    }
    return joined(base[key], mine[key], now[key])
  }
  const fields = keysOf(now, mine).map((key) => [key, field(key)] as const)
  return Object.fromEntries(fields.filter(([, value]) => value !== undefined))
}

/** The words in an item, for telling one that was rewritten from one that is new. Whether it shows is none. */
function wordsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(wordsIn)
  if (isObject(value)) return Object.entries(value).flatMap(([key, field]) => (key === 'type' ? [] : wordsIn(field)))
  return value === undefined || value === null || typeof value === 'boolean' ? [] : (String(value).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])
}

interface Item {
  value: unknown
  words: string[]
}

const itemsOf = (list: readonly unknown[]): Item[] => list.map((value) => ({ value, words: wordsIn(value) }))
const alike = (a: unknown, b: unknown) => typeof a === typeof b && Array.isArray(a) === Array.isArray(b) && (!isObject(a) || !isObject(b) || a.type === b.type)

/** How much of their words two items of one kind share, from 0 to 1. Without words they are one: the home page has each of the shop's own sections once. */
function likeness(a: Item, b: Item): number {
  if (!a.words.length && !b.words.length) return 1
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
 * the same order that agree best (the same item first, then a rewritten one), and items moved. One that stands
 * in both lists word for word is itself wherever it has gone, never another one that has only come where it stood.
 */
function origins(before: Item[], after: Item[]): { at: (number | null)[]; moved: Set<number> } {
  const times = (list: Item[], item: Item) => list.filter((other) => sameWords(other.value, item.value)).length
  const itself = (own: Item[], others: Item[]) => new Set(own.filter((item) => times(others, item) >= times(own, item)))
  const [stays, stayed] = [itself(before, after), itself(after, before)]
  /** How much two items agree: 2 for the same one, their likeness where one may be the other rewritten, and -1 where it cannot be. */
  const agree = (b: Item, a: Item) => (sameWords(b.value, a.value) ? 2 : alike(b.value, a.value) && !stays.has(b) && !stayed.has(a) ? likeness(b, a) : -1)
  const score = (b: Item, a: Item) => {
    const like = agree(b, a)
    return like < 0 ? -1 : like === 2 ? 5 : 0.1 + like
  }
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
      .map((b, i) => ({ i, like: taken.has(i) ? -1 : agree(b, a) }))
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

/** A list both changed. */
function joinedLists(base: unknown[], mine: unknown[], now: unknown[]): unknown[] {
  const values = placed(base, mine, now).map(({ value }) => value)
  // Chosen products, sizes and filters are in their list once.
  const once = !placeByPlace(base, mine, now) && [mine, now].every((list) => plain(list) && new Set(list).size === list.length)
  return once ? values.filter((value, at) => values.indexOf(value) === at) : values
}

/** An item of a joined list, with its place in each of the three it comes from, or null for one that is not there. */
interface Placed {
  value: unknown
  base: number | null
  mine: number | null
  now: number | null
}

/**
 * The list as it is now, in its order, with the items changed here, those
 * added here after the item they followed, those moved here in their new place, and those taken out
 * here left out. An item one took out and the other rewrote stays, so no words are lost unseen.
 * `items` say what each is known by, where that is not the item itself.
 */
function placed(base: unknown[], mine: unknown[], now: unknown[], items: Item[][] = [base, mine, now].map(itemsOf)): Placed[] {
  const [was, here, there] = items as [Item[], Item[], Item[]]
  const values = (list: Item[]) => list.map(({ value }) => value)
  if (placeByPlace(values(was), values(here), values(there))) return now.map((item, i) => ({ value: joined(base[i], mine[i], item), base: i, mine: i, now: i }))
  const [mineFrom, nowFrom] = [origins(was, here), origins(was, there)]
  const nowAt = new Map(nowFrom.at.flatMap((i, k) => (i === null ? [] : [[i, k] as const])))
  const mineAt = new Map(mineFrom.at.flatMap((i, j) => (i === null ? [] : [[i, j] as const])))

  const out: Placed[] = []
  now.forEach((item, k) => {
    const i = nowFrom.at[k]!
    if (i === null) {
      // Added since, and the same item here as well: once.
      const j = mine.findIndex((other, at) => mineFrom.at[at] === null && sameWords(other, item))
      return out.push({ value: item, base: null, mine: j < 0 ? null : j, now: k })
    }
    const j = mineAt.get(i)
    if (j === undefined) return sameWords(item, base[i]) ? undefined : out.push({ value: item, base: i, mine: null, now: k })
    if (!mineFrom.moved.has(j)) out.push({ value: joined(base[i], mine[j], item), base: i, mine: j, now: k })
  })

  mine.forEach((item, j) => {
    if (out.some((other) => other.mine === j)) return
    const i = mineFrom.at[j]!
    const k = i === null ? undefined : nowAt.get(i)
    // Taken out since, and only read or moved here.
    if (i !== null && k === undefined && sameWords(item, base[i])) return
    const value = i !== null && k !== undefined ? joined(base[i], item, now[k]) : item
    let before = -1
    for (let at = j - 1; at >= 0 && before < 0; at--) before = out.findIndex((other) => other.mine === at)
    out.splice(before + 1, 0, { value, base: i, mine: j, now: k ?? null })
  })
  return out
}

/** The cells of a row, and any list of one length throughout whose items stay where they are. */
const placeByPlace = (base: unknown[], mine: unknown[], now: unknown[]) => base.length === mine.length && base.length === now.length && inPlace(base, mine) && inPlace(base, now)

/** Whether a list still has its items in their places: none of them now stands in another's. */
function inPlace(base: unknown[], list: unknown[]): boolean {
  return list.every((item, at) => sameWords(item, base[at]) || (alike(item, base[at]) && !base.some((other, i) => i !== at && sameWords(item, other))))
}
