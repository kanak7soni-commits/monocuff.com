/**
 * Which photographs show a product: those of the colour chosen, the two that stand for it on a card
 * or a bag line, and the notes under them. Pure, and apart from the product page's wording
 * (./product-page), which reads the settings: the gallery runs in the customer's browser and loads
 * only this (tests/unit/shop-scripts.test.ts).
 */

/** A photograph and the colour it shows (null when it is not tied to one). */
export interface ColouredImage {
  src: string
  role?: string | null
  colourId?: number | null
}

export interface ColourGallery<T> {
  images: T[]
  /** The colour the photographs show, when it is not the colour chosen. */
  shownColourId: number | null
}

/**
 * The photographs for a colour: its own (with any not tied to a colour, such as the drawing), or,
 * when it has none, those of the first colour that has. `shownColourId` then names the colour
 * photographed, so the page can say "Shown in Ink."
 */
export function galleryForColour<T extends ColouredImage>(
  images: readonly T[],
  colourId: number,
  colourOrder: readonly number[],
): ColourGallery<T> {
  const tied = (id: number) => images.filter((image) => image.colourId === id)
  const shared = (image: T) => image.colourId == null
  if (tied(colourId).length) return { images: images.filter((i) => i.colourId === colourId || shared(i)), shownColourId: null }
  const fallback = colourOrder.find((id) => tied(id).length > 0)
  if (fallback === undefined) return { images: [...images], shownColourId: null }
  return { images: images.filter((i) => i.colourId === fallback || shared(i)), shownColourId: fallback }
}

/**
 * The photographs that stand for a product in one colour: on a card (no colour: the photographs for
 * every colour, else the first colour's) and on a bag line (the colour chosen, else as a card).
 * Product photographs belong to their colour (design/STITCHFORD.md §4.5), so a card never mixes a
 * main of one colour with the second view of another: the second view is the main's colour's, or
 * one for every colour. `images` in gallery order; `colourOrder` the product's colours in order.
 */
export function leadPhotographs<T extends ColouredImage>(
  images: readonly T[],
  colourOrder: readonly number[],
  colourId?: number | null,
): { main: T | null; alternate: T | null } {
  const of = (role: string, colour: number | null) => images.find((image) => image.role === role && (image.colourId ?? null) === colour)
  const main =
    (colourId != null ? of('main', colourId) : undefined) ??
    of('main', null) ??
    colourOrder.map((id) => of('main', id)).find(Boolean) ??
    images.find((image) => image.role === 'main') ??
    null
  if (!main) return { main: null, alternate: null }
  const colour = main.colourId ?? null
  return { main, alternate: of('alternate', colour) ?? (colour != null ? of('alternate', null) : undefined) ?? null }
}

/**
 * Adds the model's height and size to the first photograph's caption, as the Product board does
 * ("Front view. The model is 5 ft 10 in (177 cm) and wears size S.").
 */
export function withModelNote<T extends { role?: string | null; caption?: string | null }>(
  images: readonly T[],
  note: string | null,
): T[] {
  if (!note) return [...images]
  const first = images.findIndex((image) => image.role !== 'flat' && image.role !== 'detail')
  return images.map((image, index) =>
    index === first ? { ...image, caption: [image.caption?.trim(), note].filter(Boolean).join(' ') } : image,
  )
}

/**
 * Ends the caption of each colour's main photograph that is a generated stand-in with `note`
 * ("Image for illustration purposes only.", STITCHFORD.md §2.7), so the gallery says so under
 * the first frame of whichever colour is chosen; the other views of a colour are the same kind of
 * picture and are not captioned again. `isIllustration` tells a stand-in from a photograph.
 */
export function withIllustrationNotes<T extends { src: string; role?: string | null; caption?: string | null }>(
  images: readonly T[],
  isIllustration: (src: string) => boolean,
  note: string,
): T[] {
  return images.map((image) =>
    image.role === 'main' && isIllustration(image.src) ? { ...image, caption: [image.caption?.trim(), note].filter(Boolean).join(' ') } : image,
  )
}
