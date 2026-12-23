'use client'

import { useSearchParams } from 'next/navigation'
import { createContext, Suspense, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react'
import { COLOUR_PARAM, colourAsked, colourWord } from '@/lib/product-address'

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

interface Colour {
  id: number
  name: string
}

export interface ProductChoiceProviderProps {
  /** The product's colours in order: it opens in the first. */
  colours: readonly Colour[]
  /**
   * Around a product's own page, whose address then says which colour is shown (src/lib/product-address.ts): the page
   * opens in the colour its address asks for, and choosing another names it there, so that a reload, the Back button and a
   * link sent to a friend all show the colour chosen.
   */
  inAddress?: boolean
  children: ReactNode
}

/**
 * Put it around the gallery and the buy box (and anything else that follows the choice). The
 * choice outlives the buy box itself, so it is kept when live stock replaces the first render.
 */
export function ProductChoiceProvider({ colours, inAddress = false, children }: ProductChoiceProviderProps) {
  const [colourId, setColour] = useState(colours[0]?.id ?? 0)
  const [size, setSize] = useState<string | null>(null)
  const [guideOpen, setGuideOpen] = useState(false)
  // The colours as they are now, for a choice made or an address read later: a refresh brings them afresh.
  const latest = useRef(colours)
  useLayoutEffect(() => {
    latest.current = colours
  })
  // Until the router has caught up with a colour named in the address.
  const [naming, startNaming] = useTransition()
  const setColourId = useCallback(
    (id: number) => {
      setColour(id)
      if (inAddress) startNaming(() => nameInAddress(latest.current, id))
    },
    [inAddress],
  )
  const followAddress = useCallback(() => {
    const asked = colourAsked(latest.current, new URLSearchParams(window.location.search).get(COLOUR_PARAM))
    setColour((asked ?? latest.current[0])?.id ?? 0)
  }, [])
  const value = useMemo(() => ({ colourId, setColourId, size, setSize, guideOpen, setGuideOpen }), [colourId, setColourId, size, guideOpen])
  return (
    <ProductChoiceContext.Provider value={value}>
      {inAddress ? (
        // Apart, inside Suspense: what reads the address is not part of the page as it is first sent.
        <Suspense fallback={null}>
          <AddressColour naming={naming} onChange={followAddress} />
        </Suspense>
      ) : null}
      {children}
    </ProductChoiceContext.Provider>
  )
}

/**
 * Follows the colour in the address, before the page is painted: on opening it, and when a link, Back or Forward changes it.
 * The word read here only says that it changed. The colour is read from the address itself, which is up to date at once
 * when two colours are pressed one after the other; what the router reports follows a moment later, once a change to the
 * bag under way has been answered. A link pressed in that moment can lead back to the word the router reported last, which
 * then never changes: the address is therefore read again when the router has caught up.
 */
function AddressColour({ naming, onChange }: { naming: boolean; onChange: () => void }) {
  const word = useSearchParams().get(COLOUR_PARAM)
  useLayoutEffect(() => {
    if (!naming) onChange()
  }, [word, naming, onChange])
  return null
}

/** Names the colour chosen in the page's address, without a new entry in the browser's history; the first colour is the plain address. */
function nameInAddress(colours: readonly Colour[], id: number) {
  const url = new URL(window.location.href)
  const chosen = colours.find((colour) => colour.id === id)
  if (!chosen || chosen === colours[0]) url.searchParams.delete(COLOUR_PARAM)
  else url.searchParams.set(COLOUR_PARAM, colourWord(chosen))
  window.history.replaceState(null, '', url)
}

/** The shared choice, or null outside a ProductChoiceProvider. */
export function useProductChoice(): ProductChoice | null {
  return useContext(ProductChoiceContext)
}
