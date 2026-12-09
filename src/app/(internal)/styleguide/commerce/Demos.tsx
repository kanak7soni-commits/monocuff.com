'use client'

import { useRef, useState } from 'react'
import { addToBagAction } from '@/app/actions/bag'
import { formatINR, type Paise } from '@/lib/money'
import { noCostEmiFrom } from '@/lib/emi'
import { STARTING_RULES } from '@/lib/shop-rules'
import { startingSettings } from '@/lib/site/starting-settings'
import { whatsappHref } from '@/lib/site/settings'
import type { GarmentMeasurement } from '@/lib/size-chart'
import type { SizeSystem } from '@/lib/sizes'
import { Button } from '@/ui/Button'
import { ColourPicker, type ColourOption } from '@/ui/ColourPicker'
import { PinCheck } from '@/ui/PinCheck'
import { SizeGuideDrawer } from '@/ui/SizeGuideDrawer'
import { SizePicker, type SizeOption, type SizePickerHandle } from '@/ui/SizePicker'
import { toast } from '@/ui/Toast'
import { WishlistButton } from '@/ui/WishlistButton'
import styles from './commerce.module.css'

/** The styleguide shows the starting content's promises (the shop reads the live settings). */
const EXPRESS = { cities: startingSettings.delivery.expressCities, cutoffHour: startingSettings.policies.expressCutoffHour }
const HELP = { whatsappHref: whatsappHref(startingSettings.contact.clientServices.phone), alterationDays: startingSettings.policies.alterationDays }

export interface DemoProduct {
  id: number
  name: string
  price: Paise
  system: SizeSystem
  sizes: string[]
  colours: ColourOption[]
  /** Every variant with its live stock. */
  variants: { id: number; colourId: number; size: string; stock: number }[]
  swatchImage: string | null
  fitNote: string | null
  model: { heightCm: number; size: string } | null
  measurements: GarmentMeasurement[] | null
  garment: string
  image: string
}

function sizesFor(product: DemoProduct, colourId: number): SizeOption[] {
  return product.sizes.map((size) => {
    const variant = product.variants.find((v) => v.colourId === colourId && v.size === size)
    return { size, variantId: variant?.id ?? -1, stock: variant?.stock ?? 0 }
  })
}

/**
 * The buy box as the product page will compose it: colour, size (with the guide and Notify me),
 * Add to bag (which really adds to the bag), the wishlist button and the delivery check.
 */
export function BuyBoxDemo({ product }: { product: DemoProduct }) {
  const firstColour = product.colours[0]?.id ?? 0
  const [colour, setColour] = useState(firstColour)
  const [size, setSize] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guide, setGuide] = useState(false)
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState<string | null>(null)
  const picker = useRef<SizePickerHandle>(null)
  const sizes = sizesFor(product, colour)
  const chosen = sizes.find((s) => s.size === size) ?? null
  const colourName = product.colours.find((c) => c.id === colour)?.name ?? ''
  const emi = noCostEmiFrom(product.price, STARTING_RULES)

  async function addToBag() {
    setAdded(null)
    if (!chosen) {
      setError('Please select a size')
      picker.current?.focus()
      return
    }
    if (chosen.stock <= 0) {
      setError('Please choose an available size')
      picker.current?.focus()
      return
    }
    setError(null)
    setAdding(true)
    try {
      const result = await addToBagAction(chosen.variantId)
      if (result.ok) {
        const detail = `${product.name}, ${colourName}, size ${chosen.size}`
        setAdded(`Added to your bag: ${colourName}, size ${chosen.size}.`)
        toast({ message: 'Added to your bag', detail, image: { src: product.image }, action: { label: 'View bag', href: '/bag' } })
      } else {
        setError(result.message)
      }
    } finally {
      setAdding(false)
    }
  }

  return (
    <div className={styles.buyBox}>
      <div className={styles.priceBlock}>
        <span className={`price ${styles.bigPrice}`}>{formatINR(product.price)}</span>
        <span className={styles.small}>Inclusive of all taxes</span>
        {emi ? (
          <span className={styles.small}>
            No-cost EMI from <span className="price">{formatINR(emi)}</span> a month on select credit cards
          </span>
        ) : null}
      </div>
      <ColourPicker
        colours={product.colours.map((c) => ({ ...c, soldOut: product.variants.filter((v) => v.colourId === c.id).every((v) => v.stock <= 0) }))}
        value={colour}
        onChange={(id) => {
          setColour(id)
          setAdded(null)
        }}
        swatchImage={product.swatchImage}
      />
      <SizePicker
        ref={picker}
        sizes={sizes}
        system={product.system}
        value={size}
        onChange={(next) => {
          setSize(next)
          setError(null)
          setAdded(null)
        }}
        error={error}
        onGuide={() => setGuide(true)}
        fitNote={product.fitNote}
      />
      <div className={styles.actions}>
        <Button size="lg" fullWidth loading={adding} loadingLabel="Adding" onClick={() => void addToBag()}>
          Add to bag
        </Button>
        {added ? (
          <p role="status" className={styles.added}>
            {added}
          </p>
        ) : null}
        <WishlistButton productId={product.id} productName={product.name} initiallySaved={false} variant="button" image={{ src: product.image }} />
      </div>
      <div className={styles.rows}>
        <PinCheck express={EXPRESS} />
      </div>
      <SizeGuideDrawer
        help={HELP}
        open={guide}
        onClose={() => setGuide(false)}
        productName={product.name}
        system={product.system}
        sizes={product.sizes}
        measurements={product.measurements}
        selected={size}
        fitNote={product.fitNote}
        model={product.model}
        garment={product.garment}
        stock={Object.fromEntries(sizes.map((s) => [s.size, s.stock]))}
        onChoose={(next) => {
          setSize(next)
          setError(null)
          setAdded(null)
        }}
      />
    </div>
  )
}

/** A size picker held in one state, for comparing states side by side. */
export function SizePickerState({
  sizes,
  system,
  initial = null,
  error = null,
  fitNote = null,
  guide = true,
}: {
  sizes: SizeOption[]
  system: SizeSystem
  initial?: string | null
  error?: string | null
  fitNote?: string | null
  guide?: boolean
}) {
  const [value, setValue] = useState<string | null>(initial)
  return (
    <SizePicker
      sizes={sizes}
      system={system}
      value={value}
      onChange={setValue}
      error={value ? null : error}
      fitNote={fitNote}
      guideHref={guide ? '/help/size-guide' : undefined}
    />
  )
}

/** A colour picker with its own state. */
export function ColourPickerState({ colours, swatchImage }: { colours: ColourOption[]; swatchImage?: string | null }) {
  const [value, setValue] = useState(colours[0]?.id ?? 0)
  return <ColourPicker colours={colours} value={value} onChange={setValue} swatchImage={swatchImage} />
}

/** Opens the size guide for a product, with live stock when it is known. */
export function SizeGuideDemo({
  product,
  label,
  selected = null,
  stock = null,
}: {
  product: DemoProduct
  label: string
  selected?: string | null
  stock?: Record<string, number> | null
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} aria-haspopup="dialog">
        {label}
      </Button>
      <SizeGuideDrawer
        help={HELP}
        open={open}
        onClose={() => setOpen(false)}
        productName={product.name}
        system={product.system}
        sizes={product.sizes}
        measurements={product.measurements}
        selected={selected}
        fitNote={product.fitNote}
        model={product.model}
        garment={product.garment}
        stock={stock}
      />
    </>
  )
}
