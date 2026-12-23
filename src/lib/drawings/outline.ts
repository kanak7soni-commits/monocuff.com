/**
 * A drawing's path read as polygons, for the tests that measure the drawings (the lay plan's gaps
 * between pieces, the measuring shirt's margins): its curves followed point by point. Pure.
 */

export type Point = readonly [number, number]

/** How finely `outlines` follows a curve: points per curve. */
const CURVE_STEPS = 24

/**
 * A path's outlines as polygons, one for each subpath (an open one ends where it ends), with its
 * curves followed point by point. Reads absolute M, L, C, Q and Z commands only.
 */
export function outlines(path: string): Point[][] {
  const tokens = path.match(/[MLCQZ]|-?\d+(?:\.\d+)?/g) ?? []
  const shapes: Point[][] = []
  let current: Point[] = []
  let at: Point = [0, 0]
  let i = 0
  const number = () => {
    const value = Number(tokens[i++])
    if (!Number.isFinite(value)) throw new Error(`The path ${path} has a command where a number should be.`)
    return value
  }
  const point = (): Point => [number(), number()]
  while (i < tokens.length) {
    const command = tokens[i++]
    if (command === 'M') {
      if (current.length) shapes.push(current)
      at = point()
      current = [at]
    } else if (command === 'L') {
      at = point()
      current.push(at)
    } else if (command === 'C' || command === 'Q') {
      const controls = command === 'C' ? [point(), point()] : [point()]
      const end = point()
      const all = [at, ...controls, end]
      for (let step = 1; step <= CURVE_STEPS; step++) current.push(bezier(all, step / CURVE_STEPS))
      at = end
    } else if (command === 'Z') {
      if (current.length) shapes.push(current)
      current = []
    } else {
      throw new Error(`The path ${path} uses ${command}: write it with absolute M, L, C, Q and Z commands.`)
    }
  }
  if (current.length) shapes.push(current)
  return shapes
}

/** A point on a Bézier curve of any degree, by de Casteljau's construction. */
function bezier(points: readonly Point[], t: number): Point {
  let row = points
  while (row.length > 1) row = row.slice(1).map((p, k) => [row[k]![0] + (p[0] - row[k]![0]) * t, row[k]![1] + (p[1] - row[k]![1]) * t] as const)
  return row[0]!
}
