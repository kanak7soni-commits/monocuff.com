'use client'

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'

/**
 * What the parts of a product page share: the colour and size chosen in the buy box, which the
 * gallery (photographs for the colour) and the measurements beside the drawing (the size chosen)
 * follow, and the size guide, which links anywhere on the page can open.
 */
export interface ProductChoice {
  colourId: number
  setColourId: (id: number) => void
  size: string | null
  setSize: (size: string | null) => void
  guideOpen: boolean
  setGuideOpen: (open: boolean) => void
}

const ProductChoiceContext = createContext<ProductChoice | null>(null)

/**
 * Put it around the gallery and the buy box (and anything else that follows the choice). The
 * choice outlives the buy box itself, so it is kept when live stock replaces the first render.
 */
export function ProductChoiceProvider({ initialColourId, children }: { initialColourId: number; children: ReactNode }) {
  const [colourId, setColourId] = useState(initialColourId)
  const [size, setSize] = useState<string | null>(null)
  const [guideOpen, setGuideOpen] = useState(false)
  const value = useMemo(() => ({ colourId, setColourId, size, setSize, guideOpen, setGuideOpen }), [colourId, size, guideOpen])
  return <ProductChoiceContext.Provider value={value}>{children}</ProductChoiceContext.Provider>
}

/** The shared choice, or null outside a ProductChoiceProvider. */
export function useProductChoice(): ProductChoice | null {
  return useContext(ProductChoiceContext)
}
