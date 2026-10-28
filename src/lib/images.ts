import dims from '@/data/images.json'

export interface StaticImage {
  src: string
  width: number
  height: number
}

const table = dims as Record<string, { width: number; height: number }>

/** Dimensions of a graded photograph in /public/images, for next/image. */
export function staticImage(src: string): StaticImage {
  const d = table[src]
  if (!d) throw new Error(`Unknown image ${src}. Add it to scripts/images/manifest.json and run the grade script.`)
  return { src, width: d.width, height: d.height }
}

/** The media conditions in front of a `sizes` entry, and the length after them. */
const SIZES_ENTRY = /^((?:\([^)]*\)\s*(?:and\s+|or\s+)?)*)(.+)$/
const PLAIN_LENGTH = /^(\d+(?:\.\d+)?)(px|vw)$/

/**
 * The `sizes` for a photograph cropped to fill a frame of another shape (`object-fit: cover`).
 * `sizes` gives the frame's width, but a 3 : 2 photograph filling a square frame is drawn half as
 * wide again as the frame, so the browser would fetch a file too small and the photograph would
 * look soft. Each width is scaled by how much wider the photograph is than the frame
 * (`frameAspect` is the frame's width over its height); a photograph no wider than its frame keeps
 * the widths as given.
 */
export function coverSizes(sizes: string, image: { width: number; height: number }, frameAspect = 1): string {
  const factor = image.width / image.height / frameAspect
  if (!Number.isFinite(factor) || factor <= 1.01) return sizes
  const scale = Math.round(factor * 1000) / 1000
  return sizes
    .split(',')
    .map((entry) => {
      const [, media = '', length = ''] = SIZES_ENTRY.exec(entry.trim()) ?? []
      const plain = PLAIN_LENGTH.exec(length.trim())
      const scaled = plain ? `${Math.ceil(Number(plain[1]) * scale)}${plain[2]}` : `calc(${length.trim()} * ${scale})`
      return `${media}${scaled}`
    })
    .join(', ')
}
