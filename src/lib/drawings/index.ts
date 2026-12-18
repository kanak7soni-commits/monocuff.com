/**
 * The drawings the shop serves as files (public/images/drawings), each drawn by a pure function in
 * the named colours of tokens.css: the home page's hero, the cuff (./cuff.ts), and the size guide's
 * shirt laid flat with the tape (./shirt-flat.ts), which the drawer draws inline too.
 * scripts/drawings/write.ts writes them and records their sizes in src/data/images.json (credit: the
 * store, so they are never captioned as photographs or as illustrations); tests/unit/drawings.test.ts
 * checks the files are what these functions draw. The drawings on the page itself (the making band's
 * lay plan, the 404's collar pieces) are components and take the role variables instead.
 */

import type { DyeBook } from '@/lib/site/appearance'
import { CUFF_HEIGHT, CUFF_WIDTH, cuffSvg } from './cuff'
import { FLAT_FILE_WIDTH, FLAT_HEIGHT, measuringShirtSvg } from './shirt-flat'

export interface DrawingFile {
  /** Its address on the site: "/images/drawings/shirt-cuff.svg". */
  src: string
  width: number
  height: number
  svg: string
}

/** Every drawing file, in the starting colours of tokens.css (`dyeBookFrom`). */
export function drawingFiles(book: Pick<DyeBook, 'colours'>): DrawingFile[] {
  const c = book.colours
  return [
    {
      src: '/images/drawings/shirt-cuff.svg',
      width: CUFF_WIDTH,
      height: CUFF_HEIGHT,
      svg: cuffSvg({ ink: c.ink, cloth: c.sky, button: c.poplin, thread: c['madras-green'], paper: c['marker-paper'], dots: c.rule }),
    },
    {
      src: '/images/drawings/measuring-a-shirt.svg',
      width: FLAT_FILE_WIDTH,
      height: FLAT_HEIGHT,
      svg: measuringShirtSvg({ ink: c.ink, thread: c['madras-green'], paper: c['marker-paper'], dots: c.rule, tag: c.sky }),
    },
  ]
}
