/**
 * The making band's lay plan (src/lib/drawings/lay-plan.ts, drawn by src/ui/LayPlan): as on a
 * cutting-room marker, no two of a shirt's pieces meet, none crosses a selvedge or an end of the
 * lay, and each grain line runs inside its piece. The outlines are followed point by point, curves
 * included, and the gap between every two pieces measured.
 */

import { describe, expect, it } from 'vitest'
import { LAY_GRAIN, LAY_LENGTH, LAY_PIECES, LAY_WIDTH, layOutlines } from '@/lib/drawings/lay-plan'
import { outlines, type Point } from '@/lib/drawings/outline'

/** The narrowest gap the plan leaves between two pieces, and between a piece and the cloth's edges. */
const GAP = 2

function distanceToSegment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax
  const dy = by - ay
  const length = dx * dx + dy * dy
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** The closed outline's edges, the last point joined back to the first. */
function edges(outline: readonly Point[]): [Point, Point][] {
  return outline.map((p, i) => [p, outline[(i + 1) % outline.length]!])
}

/** The narrowest gap between two outlines, measured both ways. */
function gapBetween(a: readonly Point[], b: readonly Point[]): number {
  let least = Infinity
  for (const [p, q] of [
    [a, b],
    [b, a],
  ] as const) {
    for (const point of p) for (const [s, e] of edges(q)) least = Math.min(least, distanceToSegment(point, s, e))
  }
  return least
}

/** Whether a point lies inside a closed outline (even-odd rule). */
function inside([x, y]: Point, outline: readonly Point[]): boolean {
  let within = false
  for (const [[ax, ay], [bx, by]] of edges(outline)) {
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within
  }
  return within
}

const pieces = layOutlines()

describe('the lay plan', () => {
  it('cuts every piece of a shirt: the back, two fronts, two sleeves and yokes, four cuffs, two collars and bands, a pocket', () => {
    expect(pieces.map((p) => p.name)).toEqual([
      'back',
      'frontLeft',
      'frontRight',
      'sleeves 1',
      'sleeves 2',
      'yokes 1',
      'yokes 2',
      'cuffs 1',
      'cuffs 2',
      'cuffs 3',
      'cuffs 4',
      'pocket',
      'collars 1',
      'collars 2',
      'bands 1',
      'bands 2',
    ])
  })

  it('keeps every piece on the cloth, clear of both selvedges and both ends of the lay', () => {
    for (const { name, outline } of pieces) {
      for (const [x, y] of outline) {
        expect(x, name).toBeGreaterThanOrEqual(GAP)
        expect(x, name).toBeLessThanOrEqual(LAY_LENGTH - GAP)
        expect(y, name).toBeGreaterThanOrEqual(GAP)
        expect(y, name).toBeLessThanOrEqual(LAY_WIDTH - GAP)
      }
    }
  })

  it('leaves a gap between every two pieces, curves included: no two outlines meet or cross, and none lies inside another', () => {
    for (const [i, a] of pieces.entries()) {
      for (const b of pieces.slice(i + 1)) {
        expect(gapBetween(a.outline, b.outline), `${a.name} and ${b.name}`).toBeGreaterThanOrEqual(GAP - 1e-6)
        expect(inside(a.outline[0]!, b.outline), `${a.name} inside ${b.name}`).toBe(false)
        expect(inside(b.outline[0]!, a.outline), `${b.name} inside ${a.name}`).toBe(false)
      }
    }
  })

  it('runs each grain line inside its piece', () => {
    for (const { piece, y, from, to } of LAY_GRAIN) {
      const shapes = outlines(LAY_PIECES[piece])
      for (const x of [from, (from + to) / 2, to]) expect(shapes.some((shape) => inside([x, y], shape)), `${piece} at ${x}, ${y}`).toBe(true)
    }
  })

  it('reads only the commands it knows', () => {
    expect(outlines('M0 0 L10 0 L10 10 Z')).toEqual([
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
    ])
    expect(() => outlines('M0 0 l10 0 Z')).toThrow(/absolute M, L, C, Q and Z/)
  })
})
