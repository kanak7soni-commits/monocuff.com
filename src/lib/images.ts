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
