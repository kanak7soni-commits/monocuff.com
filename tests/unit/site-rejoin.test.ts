/**
 * "Restore changes" in the office's editors after a colleague has saved the same document
 * (src/lib/site/rejoin.ts): what was typed goes back, and nothing the colleague did is undone.
 */
import { describe, expect, it } from 'vitest'
import type { Block } from '@/content/types'
import { rejoin, sameWords } from '@/lib/site/rejoin'

const p = (text: string): Block => ({ type: 'p', text })
const h2 = (text: string, id: string): Block => ({ type: 'h2', text, id })

describe('words put back into a document others have saved since', () => {
  const home = {
    hero: { src: '/images/a.jpg', alt: 'Two shirts on a rail', caption: 'Oxford, in two colours.' },
    intro: 'Shirts made in India.',
    links: [
      { label: 'New in', href: '/men/new-in' },
      { label: 'Oxford shirts', href: '/men/oxford-shirts' },
    ],
  }

  it('changes what was typed and leaves what the others changed', () => {
    const mine = { ...home, hero: { ...home.hero, caption: 'Oxford, in three colours.' } }
    const now = { ...home, intro: 'Shirts made in India, for every day.', links: [home.links[0]!, { label: 'Oxfords', href: '/men/oxford-shirts' }] }
    expect(rejoin(home, mine, now)).toEqual({ ...now, hero: mine.hero })
    // The other way round it is the same document.
    expect(rejoin(home, now, mine)).toEqual({ ...now, hero: mine.hero })
  })

  it('is the document as it is now where nothing was typed, and what was typed where nobody else saved', () => {
    const typed = { ...home, intro: 'Typed.' }
    expect(rejoin(home, home, typed)).toEqual(typed)
    expect(rejoin(home, typed, home)).toEqual(typed)
    expect(rejoin(home, typed, typed)).toEqual(typed)
  })

  it('gives the words being put back where both changed the same ones', () => {
    expect(rejoin(home, { ...home, intro: 'Mine.' }, { ...home, intro: 'Theirs.' }).intro).toBe('Mine.')
  })

  it('takes out what was taken out, puts in what was put in, and reads a field without a value as one left out', () => {
    const base = { title: 'Diwali', note: 'Until Sunday.', cite: undefined as string | undefined }
    expect(rejoin(base, { title: 'Diwali' } as typeof base, { ...base, title: 'Diwali offers' })).toEqual({ title: 'Diwali offers' })
    expect(rejoin(base, { ...base, cite: 'A tailor' }, { title: 'Diwali' } as typeof base)).toEqual({ title: 'Diwali', cite: 'A tailor' })
    expect(sameWords(base, { note: 'Until Sunday.', title: 'Diwali' })).toBe(true)
    expect(sameWords(base, { title: 'Diwali' })).toBe(false)
  })

  it('keeps the words of a photograph or a link with the one they were written for', () => {
    // The photograph was replaced since, with its own description: the caption typed for the one before goes.
    const typed = { ...home.hero, alt: 'Two Oxford shirts' }
    const replaced = { src: '/images/b.jpg', alt: 'A folded shirt', caption: home.hero.caption }
    expect(rejoin(home.hero, typed, replaced)).toEqual(replaced)
    // Replaced here, and only described anew by the others: the one chosen here, with its words.
    expect(rejoin(home.hero, replaced, typed)).toEqual(replaced)
    // Two that go together all the same.
    const link = home.links[0]!
    expect(rejoin(link, { ...link, label: 'New arrivals' }, { ...link, href: '/men/new-in?sort=newest' })).toEqual({ label: 'New arrivals', href: '/men/new-in?sort=newest' })
  })

  it('takes one whole where both chose another photograph or link: the one chosen here, with its size and its words', () => {
    const rail = { src: '/uploads/rail.jpg', width: 4000, height: 6000, alt: 'A rail of shirts', caption: 'Shirts at the mill.', position: '50% 20%' }
    const mine = { src: '/uploads/folded.jpg', width: 4000, height: 6000, alt: 'A folded shirt', caption: 'Shirts at the mill.' }
    const theirs = { src: '/uploads/loom.jpg', width: 6000, height: 4000, alt: 'A loom', caption: 'The loom at Bhuj.' }
    expect(rejoin<object>(rail, mine, theirs)).toEqual(mine)
    expect(rejoin<object>(rail, theirs, mine)).toEqual(theirs)
    expect(rejoin({ label: 'Shop now', href: '/men/shirts' }, { label: 'Shop now', href: '/men/new-in' }, { label: 'Read the story', href: '/journal/linen' })).toEqual({ label: 'Shop now', href: '/men/new-in' })
  })
})

describe('the sections of a page', () => {
  const page: Block[] = [h2('Delivery', 'delivery'), p('Orders are dispatched within two days.'), p('Express delivery is available in the larger cities.'), h2('Returns', 'returns'), p('Items can be returned within fifteen days.')]

  it('keep a section added since beside one rewritten here, and the other way round', () => {
    const mine = page.map((block, i) => (i === 1 ? p('Orders are dispatched within one day.') : block))
    const now = [...page.slice(0, 3), p('Deliveries pause on public holidays.'), ...page.slice(3)]
    const both = [page[0], mine[1], page[2], now[3], page[3], page[4]]
    expect(rejoin(page, mine, now)).toEqual(both)
    expect(rejoin(page, now, mine)).toEqual(both)
  })

  it('leave out a section taken out by either, but for one the other has rewritten', () => {
    const without = page.filter((_, i) => i !== 2)
    expect(rejoin(page, without, page.map((block, i) => (i === 4 ? p('Items can be returned within thirty days.') : block)))).toEqual([page[0], page[1], page[3], p('Items can be returned within thirty days.')])
    const rewritten = p('Express delivery is available in the larger cities, and in Goa.')
    expect(rejoin(page, without, page.map((block, i) => (i === 2 ? rewritten : block)))).toEqual([page[0], page[1], rewritten, page[3], page[4]])
    expect(rejoin(page, page.map((block, i) => (i === 2 ? rewritten : block)), without)).toEqual([page[0], page[1], rewritten, page[3], page[4]])
  })

  it('go where they were moved here, with the words they have now', () => {
    const mine = [page[3]!, page[4]!, page[0]!, page[1]!, page[2]!]
    const now = page.map((block, i) => (i === 4 ? p('Items can be returned within thirty days.') : block))
    expect(rejoin(page, mine, now)).toEqual([page[3], now[4], page[0], page[1], page[2]])
    expect(rejoin(page, now, mine)).toEqual([page[3], now[4], page[0], page[1], page[2]])
  })

  it('are never taken for another one that has come to where they stood', () => {
    // Reworded here; there moved to the end, with a new one written in its place.
    const [reworded, notice] = [p('Express delivery is available in the larger cities, and in Goa.'), p('Deliveries pause on public holidays.')]
    const mine = page.with(2, reworded)
    const now = [page[0]!, page[1]!, notice, page[3]!, page[4]!, page[2]!]
    const both = [page[0], page[1], notice, page[3], page[4], reworded]
    expect(rejoin(page, mine, now)).toEqual(both)
    expect(rejoin(page, now, mine)).toEqual(both)
    // The only paragraph of a page, with a new one above it.
    expect(rejoin([page[2]!], [reworded], [notice, page[2]!])).toEqual([notice, reworded])
    expect(rejoin([page[2]!], [notice, page[2]!], [reworded])).toEqual([notice, reworded])
    // Moved up, with another one much like it written above it.
    const similar = p('Express delivery is available in the larger towns.')
    const above = [similar, page[2]!, page[0]!, page[1]!, page[3]!, page[4]!]
    for (const [one, other] of [[mine, above], [above, mine]] as const) expect(rejoin(page, one, other)).toEqual(above.with(1, reworded))
  })

  it('stand once when both added the same', () => {
    const added = p('We are closed on Republic Day.')
    expect(rejoin(page, [...page, added], [added, ...page])).toEqual([added, ...page])
  })

  it('keep the order of what was added here', () => {
    const [a, b] = [p('First.'), p('Second.')]
    expect(rejoin(page, [a, b, ...page], [...page, p('Theirs.')])).toEqual([a, b, ...page, p('Theirs.')])
    expect(rejoin([], [a, b], [p('Theirs.')])).toEqual([a, b, p('Theirs.')])
  })

  it('of two kinds are not joined into one', () => {
    const [mine, now] = [[p('Rewritten.')], [{ type: 'note', text: 'A note instead.' } as Block]]
    expect(rejoin([p('A paragraph.')], mine, now)).toEqual(expect.arrayContaining([mine[0]]))
    for (const block of rejoin([p('A paragraph.')], mine, now)) expect([p('Rewritten.'), now[0]]).toContainEqual(block)
  })
})

describe('the home page’s own sections, which have no words', () => {
  const types = ['categories', 'fabric', 'making', 'services', 'journal']
  const page = types.map((type) => ({ type, shown: true }))
  /** Every one hidden, moved to every place, and both. */
  const changes = page.flatMap((section, i) => {
    const hidden = { ...section, shown: false }
    const moved = page.flatMap((_, to) => (to === i ? [] : [section, hidden].map((one) => page.filter((__, k) => k !== i).toSpliced(to, 0, one))))
    return [page.with(i, hidden), ...moved]
  })

  it('stand there once each, shown or hidden as each was last left, whatever two people do with them', () => {
    expect(changes).toHaveLength(45)
    for (const mine of changes) {
      for (const theirs of changes) {
        const both = rejoin(page, mine, theirs)
        const about = JSON.stringify({ mine, theirs, both })
        expect(both.map(({ type }) => type).sort(), about).toEqual([...types].sort())
        for (const type of types) {
          const [here, there, joined] = [mine, theirs, both].map((list) => list.find((section) => section.type === type)!.shown)
          expect(joined, about).toBe(here && there)
        }
      }
    }
  })
})

describe('tables, points and choices', () => {
  it('keep each row with its cells', () => {
    const rows = [
      ['Metro cities', '2 days', 'Free'],
      ['Other cities', '4 days', 'Free'],
    ]
    const mine = [rows[0]!, ['Other cities', '5 days', 'Free']]
    const now = [['Metro cities', '2 days', '₹49'], rows[1]!, ['Islands', '7 days', '₹99']]
    expect(rejoin(rows, mine, now)).toEqual([now[0], mine[1], now[2]])
    // Two cells of one row, one by each; also when the two read alike afterwards.
    expect(rejoin([['A', 'B', 'C']], [['X', 'B', 'C']], [['A', 'B', 'X']])).toEqual([['X', 'B', 'X']])
    // A column added since, and a cell changed here.
    expect(rejoin([['A', 'B']], [['A', 'Changed']], [['A', 'B', 'New']])).toEqual([['A', 'Changed', 'New']])
  })

  it('have a cell in every row under every column, where one changed the columns and the other the rows', () => {
    const table = { type: 'table', caption: 'Delivery times', head: ['City', 'Days'], rows: [['Mumbai', '2 days'], ['Pune', '3 days']], numeric: [false, false] }
    const fee = { ...table, head: ['City', 'Fee', 'Days'], rows: [['Mumbai', '₹49', '2 days'], ['Pune', '₹79', '3 days']], numeric: [false, true, false] }
    const goa = { ...table, rows: [...table.rows, ['Goa', '5 days']] }
    const both = { ...fee, rows: [...fee.rows, ['Goa', '', '5 days']] }
    expect(rejoin(table, fee, goa)).toEqual(both)
    expect(rejoin(table, goa, fee)).toEqual(both)
    // A column taken out, one renamed, and a row shown on a condition.
    const byCash = { ...table, rows: [...table.rows, { cells: ['Goa', '5 days'], offered: 'cod' }] }
    expect(rejoin<object>(fee, table, { ...fee, rows: [...fee.rows, ['Goa', '₹99', '5 days']] })).toEqual(goa)
    expect(rejoin<object>(table, { ...fee, head: ['City', 'Fee', 'Working days'] }, byCash)).toEqual({ ...fee, head: ['City', 'Fee', 'Working days'], rows: [...fee.rows, { cells: ['Goa', '', '5 days'], offered: 'cod' }] })
    // A column taken out here, or moved, beside one added since: its cells are not those of the other.
    const charges = { ...table, head: ['City', 'Days', 'Charges'], rows: [['Mumbai', '2 days', 'None'], ['Pune', '3 days', '₹50']], numeric: [false, false, false] }
    const cities = { ...table, head: ['City', 'Charges'], rows: [['Mumbai', 'None'], ['Pune', '₹50']] }
    expect(rejoin<object>(table, { ...table, head: ['City'], rows: [['Mumbai'], ['Pune']], numeric: [false] }, charges)).toEqual(cities)
    expect(rejoin<object>(table, { ...table, head: ['Days', 'City'], rows: [['2 days', 'Mumbai'], ['3 days', 'Pune']] }, charges)).toEqual({
      ...charges,
      head: ['Days', 'City', 'Charges'],
      rows: [['2 days', 'Mumbai', 'None'], ['3 days', 'Pune', '₹50']],
    })
    // Renamed here and taken out since, or the other way round, it stays with its cells.
    const days = { ...table, head: ['City', 'Working days'] }
    expect(rejoin<object>(table, days, { ...table, head: ['City'], rows: [['Mumbai'], ['Pune'], ['Goa']], numeric: [false] })).toEqual({ ...days, rows: [...table.rows, ['Goa', '']] })
    expect(rejoin<object>(table, { ...table, head: ['City'], rows: [['Mumbai'], ['Pune']], numeric: [false] }, days)).toEqual(days)
    // Renamed and moved as well, it is known by its cells: one written meanwhile stays in it.
    const moved = { ...table, head: ['Arrives within', 'City'], rows: [['2 days', 'Mumbai'], ['3 days', 'Pune']] }
    const sooner = { ...table, rows: [table.rows[0]!, ['Pune', 'The next day']] }
    expect(rejoin<object>(table, sooner, moved)).toEqual({ ...moved, rows: [moved.rows[0], ['The next day', 'Pune']] })
    expect(rejoin<object>(table, moved, sooner)).toEqual({ ...moved, rows: [moved.rows[0], ['The next day', 'Pune']] })
    // Columns of figures named by one alone, as the shop's own tables name none.
    const plainly = ({ type, caption, head, rows }: typeof table) => ({ type, caption, head, rows })
    expect(rejoin<object>(plainly(table), { ...plainly(table), numeric: [false, true] }, plainly(charges))).toEqual({ ...charges, numeric: [false, true, false] })
    expect(rejoin<object>(plainly(table), plainly(charges), plainly(goa))).not.toHaveProperty('numeric')
    // Only the words of a cell and the name of its column.
    expect(rejoin(table, { ...table, head: ['City', 'Working days'] }, { ...table, rows: [table.rows[0]!, ['Pune', '4 days']] })).toEqual({ ...table, head: ['City', 'Working days'], rows: [table.rows[0], ['Pune', '4 days']] })
  })

  it('are known by their words though a column was moved and another added at the same time', () => {
    const table = {
      type: 'table',
      head: ['Payment method', 'Refunded to', 'Refund time'],
      rows: [['UPI', 'Your UPI account', 'Within 3 working days'], ['Card', 'Your card', 'Within 7 working days'], ['Cash on delivery', 'A UPI ID or bank account', 'Within 3 working days']],
    }
    const under = (rows: string[][]) => ({ ...table, head: ['Payment method', 'Refund time', 'Refunded to', 'Charges'], rows })
    const [upi, card, cash] = [['UPI', 'Within 3 working days', 'Your UPI account', 'None'], ['Card', 'Within 7 working days', 'Your card', 'None'], ['Cash on delivery', 'Within 3 working days', 'A UPI ID or bank account', '₹50']]
    const now = under([upi, card, cash] as string[][])
    /** The same, whoever of the two saved first. */
    const joined = (mine: typeof table, result: string[][]) => {
      expect(rejoin<object>(table, mine, now)).toEqual(under(result))
      expect(rejoin<object>(table, now, mine)).toEqual(under(result))
    }
    joined({ ...table, rows: table.rows.with(0, ['UPI', 'Your UPI account', 'The same day']) }, [['UPI', 'The same day', 'Your UPI account', 'None'], card!, cash!])
    joined({ ...table, rows: [...table.rows, ['Net banking', 'Your bank account', 'Within 7 working days']] }, [upi!, card!, cash!, ['Net banking', 'Within 7 working days', 'Your bank account', '']])
    // A row moved as the column was added: the time written here stays with its own payment method.
    const moved = { ...now, rows: [cash!, upi!, card!] }
    const sooner = { ...table, rows: table.rows.with(1, ['Card', 'Your card', 'Within 5 working days']) }
    expect(rejoin<object>(table, sooner, moved)).toEqual(under([cash!, upi!, ['Card', 'Within 5 working days', 'Your card', 'None']]))
    expect(rejoin<object>(table, moved, sooner)).toEqual(under([cash!, upi!, ['Card', 'Within 5 working days', 'Your card', 'None']]))
  })

  it('have a choice made by both once', () => {
    expect(rejoin(['linen'], ['linen', 'denim'], ['linen', 'oxford', 'denim'])).toEqual(['linen', 'oxford', 'denim'])
    expect(rejoin<string[] | undefined>(undefined, ['sizes'], ['fabrics'])).toEqual(['sizes', 'fabrics'])
    expect(rejoin(['a', 'b', 'c'], ['a', 'c'], ['a', 'b', 'c', 'd'])).toEqual(['a', 'c', 'd'])
    expect(rejoin(['a', 'b'], ['a', 'x'], ['a', 'b', 'x'])).toEqual(['a', 'x'])
  })
})

/** The same numbers at every run. */
function numbers(seed: number) {
  let state = seed
  return (below: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return Math.floor((state / 2_147_483_648) * below)
  }
}

describe('any two people’s changes', () => {
  const WORDS = 'cotton linen denim oxford poplin chambray collar cuff placket yoke hem stripe check plain weave thread button pocket sleeve seam'.split(' ')

  it('are both in the document when they touched different sections', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const next = numbers(seed)
      const sentence = () => Array.from({ length: 5 + next(8) }, () => WORDS[next(WORDS.length)]).join(' ')
      const page = Array.from({ length: 3 + next(8) }, (_, i) => p(`Section ${i}: ${sentence()}`))
      // Even places are theirs to change, odd ones mine.
      const change = (whose: 0 | 1, name: string) => {
        const said: string[] = []
        const gone: Block[] = []
        const out = page.flatMap((block, i): Block[] => {
          if (i % 2 !== whose) return [block]
          const what = next(4)
          const words = `${name} ${i}: ${sentence()}`
          if (what === 0) {
            gone.push(block)
            return []
          }
          if (what === 1) {
            said.push(words)
            return [block, p(words)]
          }
          if (what === 2) {
            const rewritten = `${(block as { text: string }).text} ${words}`
            said.push(rewritten)
            return [p(rewritten)]
          }
          return [block]
        })
        return { out, said, gone }
      }
      const [mine, theirs] = [change(1, 'Mine'), change(0, 'Theirs')]
      for (const [one, other] of [
        [mine.out, theirs.out],
        [theirs.out, mine.out],
      ] as const) {
        const texts = rejoin(page, one, other).map((block) => (block as { text: string }).text)
        const about = `seed ${seed}: ${JSON.stringify({ page, one, other, texts })}`
        expect(new Set(texts).size, about).toBe(texts.length)
        for (const words of [...mine.said, ...theirs.said]) expect(texts, about).toContain(words)
        for (const block of [...mine.gone, ...theirs.gone]) expect(texts, about).not.toContain((block as { text: string }).text)
        // Nothing beside that is lost or made up.
        const kept = page.filter((block) => mine.out.includes(block) && theirs.out.includes(block)).map((block) => (block as { text: string }).text)
        expect([...texts].sort(), about).toEqual([...kept, ...mine.said, ...theirs.said].sort())
      }
    }
  })

  it('leave every cell of a table under its own column', () => {
    for (let seed = 1; seed <= 1000; seed++) {
      const next = numbers(seed)
      let made = 0
      const column = () => ({ id: made++, name: `${WORDS[next(WORDS.length)]} ${made}` })
      type Column = ReturnType<typeof column>
      const columns = Array.from({ length: 2 + next(4) }, column)
      const rows = Array.from({ length: 1 + next(4) }, (_, row) => row)
      /** One column added, taken out, moved or renamed. */
      const change = (from: readonly Column[]): Column[] => {
        const out = [...from]
        const [what, at] = [next(4), next(out.length)]
        if (what === 0) out.splice(next(out.length + 1), 0, column())
        if (what === 1) out.splice(at, 1)
        if (what === 2) out.splice(next(out.length), 0, ...out.splice(at, 1))
        if (what === 3) out[at] = { ...out[at]!, name: `${out[at]!.name} ${WORDS[next(WORDS.length)]}` }
        return out
      }
      const table = (of: readonly Column[]) => ({ type: 'table', head: of.map(({ name }) => name), rows: rows.map((row) => of.map(({ id }) => `${WORDS[id]}${row}`)) })
      const [mine, theirs] = [change(columns), change(columns)]
      const out = rejoin<ReturnType<typeof table>>(table(columns), table(mine), table(theirs))
      const about = `seed ${seed}: ${JSON.stringify({ columns, mine, theirs, out })}`
      const named = new Map([...columns, ...theirs, ...mine].map(({ id, name }) => [name, id]))
      expect(out.rows, about).toEqual(rows.map((row) => out.head.map((name) => `${WORDS[named.get(name)!]}${row}`)))
      for (const added of [...mine, ...theirs].filter(({ id }) => id >= columns.length)) expect(out.head, about).toContain(added.name)
      for (const { id, name } of columns) if (![mine, theirs].every((version) => version.some((other) => other.id === id)) && [mine, theirs].every((version) => version.every((other) => other.id !== id || other.name === name))) expect(out.head, about).not.toContain(name)
    }
  })
})
