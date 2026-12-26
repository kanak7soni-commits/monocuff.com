'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { addToBagAction } from '@/app/actions/bag'
import type { Paise } from '@/lib/money'
import { nameInColour, soldOutAnswer } from '@/lib/product-display'
import { cutRelaxed, type GarmentMeasurement } from '@/lib/size-chart'
import { startingSize, type SizeSystem } from '@/lib/sizes'
import { useAdded } from '@/ui/BagDrawer/useAdded'
import { useNotAdded } from '@/ui/BagDrawer/useNotAdded'
import { Button } from '@/ui/Button'
import { ColourPicker } from '@/ui/ColourPicker'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { pinnedBar } from '@/ui/PinnedBar'
import { SizeGuideDrawer, type SizeHelp } from '@/ui/SizeGuideDrawer'
import { ShopStatusNotice, useNotTakingOrders } from '@/ui/ShopStatus'
import { SizePicker, type SizeOption, type SizePickerHandle } from '@/ui/SizePicker'
import { sentFrom } from '@/ui/still-there'
import { useWhenHidden } from '@/ui/useWhenHidden'
import { WishlistButton, type WishlistButtonProps } from '@/ui/WishlistButton'
import { withoutCookies } from '@/ui/without-cookies'
import { ProductChoiceProvider, useProductChoice, type ProductChoice } from './context'
import styles from './BuyBox.module.css'

export { ProductChoiceProvider, useProductChoice, type ProductChoice } from './context'

export interface BuyBoxProduct {
  id: number
  /** "The Oxford Shirt" */
  name: string
  price: Paise
  sizeSystem: SizeSystem
  /** In display order. */
  sizes: string[]
  colours: { id: number; name: string; hex: string }[]
  variants: { id: number; colourId: number; size: string }[]
  /** The fabric's photographed swatch, tinted for each colour. */
  swatchImage: string | null
  /** Under the sizes: "Regular fit. We recommend your usual size." */
  fitNote: string | null
  /** The size guide's note on ease, else the fit note. */
  guideNote: string | null
  model: { heightCm: number; size: string } | null
  measurements: GarmentMeasurement[] | null
  /** "Shirt", for "Shirt measurements, laid flat" in the size guide. */
  garment: string
  /** Colours with photographs of their own. A colour without any is shown in the first of these. */
  photographedColourIds: number[]
  /** The main photograph, for the wishlist confirmation. */
  image: string
  /** The main photograph of each colour that has its own, by the colour's id. */
  imageOf?: Readonly<Record<number, string>>
}

export interface BuyBoxProps {
  product: BuyBoxProduct
  /**
   * Live stock by variant id. Null while it is being read: every size is offered without a stock
   * note, and the bag checks stock when Add to bag is pressed.
   */
  stock: Readonly<Record<number, number>> | null
  /** The colours of it in the viewer's wishlist: the hearts stand for the colour chosen (`WishlistSync` corrects them either way). */
  savedColourIds?: readonly number[]
  /** The size guide's WhatsApp link and size charts, from the store's settings. */
  help: SizeHelp
  /** The office's preview: colours and sizes can be chosen, and nothing can be bought, saved or requested. */
  preview?: boolean
  className?: string
}

/** Stands in for stock while it is unknown: plenty, so no size reads as low or sold out. */
const UNKNOWN_STOCK = 99

const SELECT_SIZE = 'Please choose a size.'

/**
 * The buy box of the Product and MProduct boards: named colour swatches, size buttons with the
 * guide and Notify me, Add to bag (which opens the bag drawer on "Added to your bag") and Add to
 * wishlist. Below 1080 px a bar with the heart and Add to bag rises from the foot of the screen
 * whenever the buy box's own Add to bag is out of view.
 *
 * The colour and size are kept in a `ProductChoiceProvider`, so the gallery and the measurements
 * can follow them; without one, the buy box keeps its own.
 */
export function BuyBox(props: BuyBoxProps) {
  const choice = useProductChoice()
  if (choice) return <BuyBoxBody {...props} choice={choice} />
  return (
    <ProductChoiceProvider colours={props.product.colours}>
      <OwnChoice {...props} />
    </ProductChoiceProvider>
  )
}

function OwnChoice(props: BuyBoxProps) {
  const choice = useProductChoice()
  return choice ? <BuyBoxBody {...props} choice={choice} /> : null
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function BuyBoxBody({ product, stock, savedColourIds = [], help, preview = false, className, choice }: BuyBoxProps & { choice: ProductChoice }) {
  const { colourId, setColourId, size, setSize, guideOpen, guideOpening, setGuideOpen } = choice
  const added = useAdded()
  const notTaking = useNotTakingOrders()
  const picker = useRef<SizePickerHandle>(null)
  const sizesRef = useRef<HTMLDivElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const notAdded = useNotAdded(setRefusal)
  const [adding, setAdding] = useState(false)
  // The colour and size chosen are kept for the next visit; what was wrong with a press is not.
  useWhenHidden(() => {
    setError(null)
    setRefusal(null)
  })

  const colour = product.colours.find((c) => c.id === colourId) ?? product.colours[0]
  const stockOf = (variantId: number) => (stock ? Math.max(0, stock[variantId] ?? 0) : UNKNOWN_STOCK)
  const sizesFor = (id: number | undefined): SizeOption[] =>
    product.sizes.flatMap((s) => {
      const variant = product.variants.find((v) => v.colourId === id && v.size === s)
      return variant ? [{ size: s, variantId: variant.id, stock: stockOf(variant.id) }] : []
    })
  const sizes = sizesFor(colour?.id)
  const chosen = sizes.find((s) => s.size === (size ?? startingSize(sizes, product.sizeSystem))) ?? null
  const colours = product.colours.map((c) => ({
    ...c,
    soldOut: stock !== null && sizesFor(c.id).every((s) => s.stock <= 0),
  }))
  // What the hearts here stand for: the product in the colour chosen, saved with the size chosen and confirmed by the colour's photograph.
  const heart = colour && !preview
    ? {
        productId: product.id,
        productName: nameInColour(product.name, colour.name, product.colours.length),
        initiallySaved: savedColourIds.includes(colour.id),
        choice: { colourId: colour.id, size: chosen?.size },
        image: { src: product.imageOf?.[colour.id] ?? product.image },
      }
    : null
  const photographed = product.photographedColourIds
  const shownIn =
    colour && photographed.length > 0 && !photographed.includes(colour.id)
      ? product.colours.find((c) => c.id === photographed[0])?.name ?? null
      : null

  function focusSizes() {
    picker.current?.focus()
    const group = sizesRef.current
    if (!group) return
    const box = group.getBoundingClientRect()
    if (box.top < 0 || box.bottom > window.innerHeight - 96) {
      group.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    }
  }

  async function addToBag() {
    if (adding || preview) return
    setRefusal(null)
    if (!chosen) {
      setError(SELECT_SIZE)
      focusSizes()
      return
    }
    if (chosen.stock <= 0) {
      setError(soldOutAnswer({ sizes, otherColour: colours.some((c) => c.id !== colour?.id && !c.soldOut) }))
      focusSizes()
      return
    }
    setError(null)
    const blocked = withoutCookies('keep your bag')
    if (blocked) return setRefusal(blocked)
    setAdding(true)
    const item = { title: nameInColour(product.name, colour?.name, product.colours.length), href: window.location.pathname + window.location.search }
    const there = sentFrom()
    try {
      const result = await addToBagAction(chosen.variantId)
      if (result.ok) added(result.cart, [chosen.variantId], there)
      else notAdded(item, result.message)
    } catch (error) {
      notAdded(item, oldPage(error))
    } finally {
      setAdding(false)
    }
  }

  const sizeStock = Object.fromEntries(sizes.map((s) => [s.size, s.stock]))

  return (
    <div className={className ? `${styles.box} ${className}` : styles.box}>
      <div className={styles.colours}>
        <ColourPicker
          colours={colours}
          value={colour?.id ?? 0}
          onChange={(id) => {
            setColourId(id)
            setError(null)
            setRefusal(null)
          }}
          swatchImage={product.swatchImage}
        />
        <p className={styles.shownIn} aria-live="polite">
          {shownIn ? `Shown in ${shownIn}.` : ''}
        </p>
      </div>

      <div ref={sizesRef} className={styles.sizes}>
        <SizePicker
          ref={picker}
          sizes={sizes}
          system={product.sizeSystem}
          value={chosen?.size ?? null}
          onChange={(next) => {
            setSize(next)
            setError(null)
            setRefusal(null)
          }}
          error={error}
          onGuide={() => setGuideOpen(true)}
          fitNote={product.fitNote}
          charts={help.charts}
          notify={!preview}
        />
      </div>

      <div ref={actionsRef} className={styles.actions}>
        <Button size="lg" fullWidth disabled={preview} loading={adding} loadingLabel="Adding to your bag" onClick={() => void addToBag()}>
          Add to bag
        </Button>
        {refusal ? (
          <p role="alert" className={styles.refusal}>
            <Icon name="alert" size={16} strokeWidth={1.4} />
            {refusal}
          </p>
        ) : null}
        {notTaking && !preview ? <ShopStatusNotice status={notTaking} /> : null}
        {heart ? <WishlistButton variant="button" {...heart} /> : null}
      </div>

      {heart ? <StickyAddBar watch={actionsRef} heart={heart} adding={adding} onAdd={() => void addToBag()} /> : null}

      <SizeGuideDrawer
        open={guideOpen}
        opening={guideOpening}
        onClose={() => setGuideOpen(false)}
        productName={product.name}
        system={product.sizeSystem}
        sizes={product.sizes}
        measurements={product.measurements}
        selected={chosen?.size ?? null}
        fitNote={product.guideNote ?? product.fitNote}
        relaxedCut={cutRelaxed(product.fitNote ?? product.guideNote)}
        model={product.model}
        garment={product.garment}
        stock={stock ? sizeStock : null}
        offered={sizes.map((s) => s.size)}
        help={help}
        onChoose={(next) => {
          setSize(next)
          setError(null)
          setRefusal(null)
        }}
      />
    </div>
  )
}

/** The phone's bar: shown only while the buy box's own Add to bag is out of view (MProduct board). */
function StickyAddBar({
  watch,
  heart,
  adding,
  onAdd,
}: {
  watch: RefObject<HTMLDivElement | null>
  heart: WishlistButtonProps
  adding: boolean
  onAdd: () => void
}) {
  const [mainOut, setMainOut] = useState(false)
  const [footerIn, setFooterIn] = useState(false)
  const barRef = useRef<HTMLDivElement>(null)
  const shown = mainOut && !footerIn

  useEffect(() => {
    const target = watch.current
    if (!target || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setMainOut(entry ? !entry.isIntersecting : false))
    observer.observe(target)
    // The bar steps aside for the footer, so it never covers the footer's last lines.
    const footer = document.querySelector('footer')
    const footerObserver = new IntersectionObserver(([entry]) => setFooterIn(entry?.isIntersecting ?? false))
    if (footer) footerObserver.observe(footer)
    return () => {
      observer.disconnect()
      footerObserver.disconnect()
    }
  }, [watch])

  // While the bar is up, a focused control and a message ("Added to your wishlist") stand clear of it.
  useEffect(() => (shown ? pinnedBar(barRef.current) : undefined), [shown])

  // Hidden, the bar is inert at once: it slides away for a moment while still drawn, and its buttons
  // must not be reached by Tab (or read as focusable inside aria-hidden) meanwhile.
  return (
    <div ref={barRef} className={styles.bar} data-scrolls-away="" data-shown={shown || undefined} aria-hidden={!shown || undefined} inert={!shown || undefined}>
      <WishlistButton variant="square" {...heart} />
      <Button fullWidth loading={adding} loadingLabel="Adding to your bag" onClick={onAdd} className={styles.barAdd}>
        Add to bag
      </Button>
    </div>
  )
}

const subscribeNothing = () => () => {}

/**
 * "View the size guide": a link to the size guide page until the page is interactive
 * (and without JavaScript), then a button that opens the size guide drawer over the page.
 */
export function SizeGuideLink({ children = 'View the size guide', className }: { children?: string; className?: string }) {
  const choice = useProductChoice()
  const interactive = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  )
  if (!interactive || !choice) {
    return (
      <Link href="/help/size-guide" className={className ? `${styles.guideLink} ${className}` : styles.guideLink}>
        {children}
      </Link>
    )
  }
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => choice.setGuideOpen(true)}
      className={className ? `${styles.guideLink} ${className}` : styles.guideLink}
    >
      {children}
    </button>
  )
}
