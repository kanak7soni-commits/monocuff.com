import type { Paise } from '@/lib/money'
import type { SizeSystem } from '@/lib/sizes'

/** One piece of a look or a story, with what is needed to choose a colour and a size. */
export interface LookPiece {
  id: number
  slug: string
  href: string
  name: string
  fabricLine: string
  price: Paise
  priorPrice: Paise | null
  sizeSystem: SizeSystem
  image: { src: string; width: number; height: number; alt: string; position?: string }
  /** The fabric's photographed swatch, tinted for each colour. */
  swatchImage: string | null
  colours: { id: number; name: string; hex: string }[]
  variants: { id: number; colourId: number; size: string }[]
}
