/**
 * Writes the drawings the shop serves as files (src/lib/drawings: the home page's cuff and the size
 * guide's shirt with the tape) into public/images/drawings, in the named colours of
 * src/theme/tokens.css, and records each one's size in src/data/images.json with the store as its
 * credit, keeping every other entry. Run it after changing a drawing or the starting colours:
 *
 *   npx tsx scripts/drawings/write.ts
 *
 * tests/unit/drawings.test.ts fails while a file differs from what the code draws.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { drawingFiles } from '../../src/lib/drawings'
import { dyeBookFrom } from '../../src/lib/site/appearance'
import { store } from '../../src/theme/store'

const root = path.resolve(import.meta.dirname, '..', '..')
const book = dyeBookFrom(readFileSync(path.join(root, 'src', 'theme', 'tokens.css'), 'utf8'))
const imagesFile = path.join(root, 'src', 'data', 'images.json')
const images = JSON.parse(readFileSync(imagesFile, 'utf8')) as Record<string, Record<string, unknown>>

for (const drawing of drawingFiles(book)) {
  const file = path.join(root, 'public', drawing.src)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, drawing.svg)
  images[drawing.src] = { credit: store.name, height: drawing.height, width: drawing.width }
  console.log(`${drawing.src}: ${drawing.width} x ${drawing.height}`)
}

const sorted = Object.fromEntries(
  Object.keys(images)
    .sort()
    .map((key) => [key, Object.fromEntries(Object.keys(images[key]!).sort().map((field) => [field, images[key]![field]]))]),
)
writeFileSync(imagesFile, `${JSON.stringify(sorted, null, 1)}\n`)
