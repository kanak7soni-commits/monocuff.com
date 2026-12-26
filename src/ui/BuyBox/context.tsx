'use client'

import { useSearchParams } from 'next/navigation'
import { createContext, Suspense, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from 'react'
import { COLOUR_PARAM, colourAsked, colourWord } from '@/lib/product-address'
import { useWhenHidden } from '@/ui/useWhenHidden'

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
  /** Which opening of it: the buy box that shows the live stock may still hold the guide as it was left on an earlier visit. */
  guideOpening: number
  setGuideOpen: (open: boolean) => void
}

/** The choice as it is, and as the server drew the page: in the first colour, without a size. */
const ProductChoiceContext = createContext<{ now: ProductChoice; asSent: ProductChoice } | null>(null)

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
  const firstColour = colours[0]?.id ?? 0
  const [colourId, setColour] = useState(firstColour)
  const [size, setSize] = useState<string | null>(null)
  const [guide, setGuide] = useState({ open: false, opening: 0 })
  const setGuideOpen = useCallback((open: boolean) => setGuide(({ opening }) => ({ open, opening: open ? opening + 1 : opening })), [])
  // Left open with Back, it would show for a moment as the page is opened next: the buy box is then drawn anew until the
  // live stock has come, and its guide with it.
  useWhenHidden(() => setGuideOpen(false))
  // The colours as they are now, for a choice made or an address read later: a refresh brings them afresh.
  const latest = useRef(colours)
  // The address the page was last shown at, and whether it was changed here since the router showed it (keepPlace, below).
  const shownAt = useRef<{ address: string; named: boolean } | null>(null)
  useLayoutEffect(() => {
    const before = shownAt.current
    const refreshed = latest.current !== colours
    latest.current = colours
    if (!inAddress) return
    shownAt.current = { address: window.location.href, named: isNamedHere() }
    if (refreshed && before?.named && before.address === shownAt.current.address) keepPlace()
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
  const value = useMemo(() => {
    const now = { colourId, setColourId, size, setSize, guideOpen: guide.open, guideOpening: guide.opening, setGuideOpen }
    return { now, asSent: { ...now, colourId: firstColour, size: null, guideOpen: false } }
  }, [colourId, firstColour, setColourId, size, guide, setGuideOpen])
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

/** Marks an entry of the browser's history whose address was changed here, until the router next brings the page from the server and writes the entry afresh. */
const NAMED_HERE = 'colourNamedHere'

const isNamedHere = () => Boolean((window.history.state as Record<string, unknown> | null)?.[NAMED_HERE])

/**
 * Leaves the page where it is, whatever scrolls it before it is painted. An address changed here is news to the router: when
 * a change to the bag or the wishlist next brings the page afresh, it takes that for a move to another page, and scrolls to
 * its top. (`router.replace` would keep the two in step, but asks the server for the page at every colour, and without a
 * connection leaves the customer with the browser's own error page.)
 */
function keepPlace() {
  const { scrollX: left, scrollY: top } = window
  queueMicrotask(() => window.scrollTo({ left, top, behavior: 'instant' }))
}

/** Names the colour chosen in the page's address, without a new entry in the browser's history and without asking the server; the first colour is the plain address. */
function nameInAddress(colours: readonly Colour[], id: number) {
  const url = new URL(window.location.href)
  const chosen = colours.find((colour) => colour.id === id)
  if (!chosen || chosen === colours[0]) url.searchParams.delete(COLOUR_PARAM)
  else url.searchParams.set(COLOUR_PARAM, colourWord(chosen))
  window.history.replaceState({ [NAMED_HERE]: true }, '', url)
}

const never = () => () => {}

/**
 * The shared choice, or null outside a ProductChoiceProvider. A part of the page that arrives late (the live stock) can
 * find a choice made already: it takes over the page as the server drew it, and follows the choice in the same moment.
 */
export function useProductChoice(): ProductChoice | null {
  const choice = useContext(ProductChoiceContext)
  const takingOver = useSyncExternalStore(
    never,
    () => false,
    () => true,
  )
  return choice && (takingOver ? choice.asSent : choice.now)
}
