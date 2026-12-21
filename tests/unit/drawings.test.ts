/**
 * The drawings the shop serves as files (src/lib/drawings, written by scripts/drawings/write.ts): the
 * home page's cuff (STITCHFORD.md §2.7) and the size guide's shirt with the tape (§2.6). Each file is
 * what the code draws in tokens.css's starting colours, so a change to either shows here until the
 * script is run again, and each is recorded in images.json with its size.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import images from '@/data/images.json'
import { drawingFiles } from '@/lib/drawings'
import { CUFF_ALT } from '@/lib/drawings/cuff'
import { FLAT_DOTS, FLAT_FILE_MARGIN, FLAT_OUTLINE, MEASURES, MEASURING_SHIRT_ALT, TAPE, tapeTicks } from '@/lib/drawings/shirt-flat'
import { outlines } from '@/lib/drawings/outline'
import { dyeBookFrom } from '@/lib/site/appearance'
import { store } from '@/theme/store'
import { COMPLIMENTARY, EXCLAMATION, HYPE, NOT_OFFERED, OLD_SHOP } from '../voice'

const root = join(__dirname, '..', '..')
const book = dyeBookFrom(readFileSync(join(root, 'src', 'theme', 'tokens.css'), 'utf8'))
const files = drawingFiles(book)
const table = images as Record<string, { width: number; height: number; credit?: string }>

describe('the drawing files', () => {
  it.each(files.map((d) => [d.src, d] as const))('%s is what the code draws, and images.json has its size', (src, drawing) => {
    expect(readFileSync(join(root, 'public', src), 'utf8'), `run npx tsx scripts/drawings/write.ts`).toBe(drawing.svg)
    expect(table[src]).toEqual({ credit: store.name, width: drawing.width, height: drawing.height })
    expect(drawing.svg).toContain(`viewBox="0 0 ${drawing.width} ${drawing.height}"`)
    // Each carries its own title, for anyone who opens the file itself.
    expect(drawing.svg).toMatch(/<title id="title">[^<]{20,}<\/title>/)
  })
})

describe('the hero: the cuff', () => {
  const cuff = files.find((d) => d.src === '/images/drawings/shirt-cuff.svg')!

  it('is a 4 : 5 drawing in ink on marker paper, the cloth sky and the button poplin', () => {
    expect(cuff.width / cuff.height).toBe(4 / 5)
    for (const colour of [book.colours.ink, book.colours['marker-paper'], book.colours.sky, book.colours.poplin]) expect(cuff.svg).toContain(colour)
  })

  it('touches the brand green in one place only: the cross-stitch through the cuff button', () => {
    const green = book.colours['madras-green']
    expect(cuff.svg.split(green).length - 1).toBe(1)
    expect(cuff.svg).toMatch(new RegExp(`<path d="M[^"]+" stroke="${green}" stroke-width="9"/>`))
    // No other colour of the palette's grounds or warnings.
    for (const other of [book.colours['bengal-red'], book.colours['madras-green-deep']]) expect(cuff.svg).not.toContain(other)
  })

  it('is described by what it shows, without naming the green thread production does not sew yet (STITCHFORD.md §2.6)', () => {
    expect(CUFF_ALT).toMatch(/^Drawing of the cuff of a sky blue Oxford shirt/)
    expect(CUFF_ALT).not.toMatch(/green|thread|stitch/i)
    for (const rule of [EXCLAMATION, COMPLIMENTARY, NOT_OFFERED, HYPE, OLD_SHOP]) expect(rule.test(CUFF_ALT), String(rule)).toBe(false)
  })
})

describe('the tape across the chest', () => {
  it('lies along A, from the armpit, with a tick every 5 cm and a long one every 10 cm', () => {
    const a = /^M(\d+(?:\.\d+)?) (\d+(?:\.\d+)?) L(\d+(?:\.\d+)?) /.exec(MEASURES.A.line)!.slice(1).map(Number)
    expect(TAPE.zero).toBe(a[0])
    expect((TAPE.y0 + TAPE.y1) / 2).toBeCloseTo(a[1]!, 0)
    expect(TAPE.x0).toBeLessThan(TAPE.zero)
    expect(TAPE.x1).toBeGreaterThan(a[2]!)
    const ticks = tapeTicks()
    expect(ticks.length).toBeGreaterThan(8)
    expect(ticks.map((t) => t.long)).toEqual(ticks.map((_, i) => i % 2 === 1))
    for (const [i, tick] of ticks.entries()) expect(tick.x).toBeCloseTo(TAPE.zero + (i + 1) * 5 * TAPE.cm, 0)
    // A size M measures about 54 cm across the chest, A's full length.
    expect((a[2]! - a[0]!) / TAPE.cm).toBeCloseTo(54, 0)
  })

  it('is in the help page’s drawing with all four points, as each product’s drawing marks them', () => {
    const measuring = files.find((d) => d.src === '/images/drawings/measuring-a-shirt.svg')!
    for (const point of ['A', 'B', 'C', 'D']) expect(measuring.svg).toContain(`>${point}</text>`)
    expect(measuring.svg).toContain(book.colours.sky)
    expect(MEASURING_SHIRT_ALT).toBe('Drawing of a shirt laid flat with a tape measure across the chest, marked A for chest, B for length, C for sleeve and D for shoulder')
  })

  it('lies on the marker paper the drawer shows it on: a dot in rule every centimetre', () => {
    const measuring = files.find((d) => d.src === '/images/drawings/measuring-a-shirt.svg')!
    // The drawer's paper is src/ui/PatternPaper with this texture, one tile to the centimetre.
    const texture = readFileSync(join(root, 'public', 'textures', 'marker-dots.svg'), 'utf8').toLowerCase()
    const step = Number(/<svg[^>]* width="(\d+)"/.exec(texture)![1])
    const r = Number(/<circle[^>]* r="([\d.]+)"/.exec(texture)![1])
    expect(FLAT_DOTS).toEqual({ step, r })
    expect(texture).toContain(`fill="${book.colours.rule}"`)
    expect(measuring.svg).toContain(`<circle cx="${step / 2}" cy="${step / 2}" r="${r}" fill="${book.colours.rule}" stroke="none"/>`)
    expect(measuring.svg).toContain(`<rect width="${measuring.width}" height="${measuring.height}" fill="url(#dots)" stroke="none"/>`)
  })

  it('clears every edge of its paper, the left cuff and the marker at B included', () => {
    const measuring = files.find((d) => d.src === '/images/drawings/measuring-a-shirt.svg')!
    expect(measuring.svg).toContain(`<g transform="translate(${FLAT_FILE_MARGIN} 0)">`)
    const xs: number[] = [TAPE.x0, TAPE.x1]
    const ys: number[] = [TAPE.y0, TAPE.y1]
    for (const path of Object.values(FLAT_OUTLINE)) {
      for (const shape of outlines(path)) {
        xs.push(...shape.map(([x]) => x))
        ys.push(...shape.map(([, y]) => y))
      }
    }
    for (const { marker } of Object.values(MEASURES)) {
      xs.push(marker.x - marker.r, marker.x + marker.r)
      ys.push(marker.y - marker.r, marker.y + marker.r)
    }
    // Each line is 1.6 wide, half of it beyond the point it is drawn through.
    const half = 0.8
    expect(FLAT_FILE_MARGIN + Math.min(...xs) - half).toBeGreaterThanOrEqual(12)
    expect(measuring.width - (FLAT_FILE_MARGIN + Math.max(...xs) + half)).toBeGreaterThanOrEqual(12)
    expect(Math.min(...ys) - half).toBeGreaterThanOrEqual(12)
    expect(measuring.height - (Math.max(...ys) + half)).toBeGreaterThanOrEqual(12)
  })
})
