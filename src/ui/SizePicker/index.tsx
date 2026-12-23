'use client'

import Link from 'next/link'
import { useId, useImperativeHandle, useRef, useState, type CSSProperties, type Ref } from 'react'
import { sizeStockNote } from '@/lib/product-display'
import { conversionLine, sizeRangeLine, type BodyCharts } from '@/lib/size-chart'
import type { SizeSystem } from '@/lib/sizes'
import { Icon } from '@/ui/Icon'
import { NotifyMe } from '@/ui/NotifyMe'
import { useShopChoices } from '@/ui/ShopChoices'
import { Typeset } from '@/ui/Typeset'
import styles from './SizePicker.module.css'

export interface SizeOption {
  size: string
  variantId: number
  /** Live stock for this size in the colour shown. */
  stock: number
}

/** What the buy box can do with the picker: move focus to it when Add to bag is pressed without a size. */
export interface SizePickerHandle {
  focus: () => void
}

export interface SizePickerProps {
  sizes: SizeOption[]
  system: SizeSystem
  /** The chosen size, or null. */
  value: string | null
  onChange: (size: string) => void
  /** "Please choose a size.": shown by the legend in red and announced. */
  error?: string | null
  /** Opens the size guide drawer; the button is shown when this is given. */
  onGuide?: () => void
  /** A link to the size guide page instead, when there is no drawer (`onGuide` wins). */
  guideHref?: string
  /** The product's fit, in muted text under the conversion line ("Regular fit. We recommend your usual size."). */
  fitNote?: string | null
  /** Whether Notify me may be offered here at all, where the store offers it: not in the office's preview of a product. */
  notify?: boolean
  /** The size charts as edited in the office, for the conversion line; the starting ones when left out. */
  charts?: BodyCharts
  ref?: Ref<SizePickerHandle>
  className?: string
}

/**
 * Size buttons in a fieldset ("Size: S"), as on the Product and Components boards: "Only 2 left"
 * under a low size with a corner in the thread's colour, a sold-out size dashed and struck through with
 * "Sold out", the conversion line under the row ("M (40) fits a chest of 38½ to 40 in (98 to 102 cm).")
 * and the size guide beside it. Choosing a sold-out size opens Notify me in place, where
 * the store offers it.
 */
export function SizePicker({
  sizes,
  system,
  value,
  onChange,
  error,
  onGuide,
  guideHref,
  fitNote,
  notify: here = true,
  charts,
  ref,
  className,
}: SizePickerProps) {
  const id = useId()
  const { low, notify: offered } = useShopChoices()
  const notify = offered && here
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const [notifyFocus, setNotifyFocus] = useState(false)

  useImperativeHandle(
    ref,
    () => ({
      focus() {
        const first = sizes.find((s) => s.stock > 0) ?? sizes[0]
        const target = first ? buttons.current.get(first.size) : undefined
        target?.focus()
      },
    }),
    [sizes],
  )

  const chosen = sizes.find((s) => s.size === value) ?? null
  const soldOut = sizes.filter((s) => s.stock <= 0)
  const line = chosen ? conversionLine(system, chosen.size, charts) : sizeRangeLine(system, sizes.map((s) => s.size), charts)
  const count = sizes.length
  // Up to four sizes sit in one row; more go three to a row until the picker is wide enough for
  // all of them (a container query, so it fits whatever column the page puts it in).
  const style = { '--cols': count <= 4 ? count : 3 } as CSSProperties

  function choose(size: string, focusNotify = false) {
    setNotifyFocus(focusNotify)
    onChange(size)
  }

  const guide = onGuide ? (
    <button type="button" className={styles.guide} aria-haspopup="dialog" onClick={onGuide}>
      <Icon name="ruler" size={20} />
      <span className={styles.guideText}>Size guide</span>
    </button>
  ) : guideHref ? (
    <Link href={guideHref} className={styles.guide}>
      <Icon name="ruler" size={20} />
      <span className={styles.guideText}>Size guide</span>
    </Link>
  ) : null

  const labelId = `${id}-label`
  const errorId = `${id}-error`

  // A labelled group rather than a fieldset, so the label row, the sizes, the conversion line
  // and the guide can be laid out as on each board (the guide beside the label on phones,
  // beside the conversion line from 768 px). The semantics are the same: a named group.
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-describedby={error ? errorId : undefined}
      className={className ? `${styles.picker} ${className}` : styles.picker}
    >
      <p id={labelId} className={styles.legend}>
        {/* One inline run, so it is read as "Size: S" without a pause before the colon. */}
        <span>
          Size{chosen ? <span className={styles.value}>: {chosen.size}</span> : null}
        </span>
      </p>
      {error ? (
        <p id={errorId} role="alert" className={styles.error}>
          <Icon name="alert" size={16} strokeWidth={1.4} />
          {error}
        </p>
      ) : null}
      {guide}

      <div className={error ? `${styles.grid} ${styles.invalid}` : styles.grid} style={style} data-count={Math.min(count, 6)}>
        {sizes.map((option) => {
          const pressed = option.size === chosen?.size
          const note = sizeStockNote(option.stock, low)
          const classes = [
            styles.size,
            pressed ? styles.pressed : null,
            note === 'Sold out' ? styles.soldOut : note ? styles.low : null,
          ]
            .filter(Boolean)
            .join(' ')
          return (
            <button
              key={option.variantId}
              ref={(element) => {
                if (element) buttons.current.set(option.size, element)
                else buttons.current.delete(option.size)
              }}
              type="button"
              aria-pressed={pressed}
              onClick={() => choose(option.size)}
              className={classes}
            >
              <span className={/^\d+$/.test(option.size) ? `${styles.label} num` : styles.label}>{option.size}</span>
              {/* Named by its visible words: "M Only 2 left", "L Sold out". */}
              {note ? <> <span className={styles.note}>{note}</span></> : null}
            </button>
          )
        })}
      </div>

      <div className={styles.lines}>
        {line ? <span className={styles.line}>{line}</span> : null}
        {fitNote ? (
          <span>
            <Typeset text={fitNote} />
          </span>
        ) : null}
      </div>

      {notify && chosen && chosen.stock <= 0 ? (
        <NotifyMe key={chosen.variantId} variantId={chosen.variantId} size={chosen.size} autoFocus={notifyFocus} className={styles.notify} />
      ) : notify && soldOut.length === 1 && soldOut[0] ? (
        <p className={styles.soldOutLine}>
          <span>{system === 'one-size' ? 'This item' : `Size ${soldOut[0].size}`} is sold out.</span>
          <button type="button" className={styles.textButton} onClick={() => choose(soldOut[0]!.size, true)}>
            Notify me<span className="visually-hidden"> when {system === 'one-size' ? 'this item' : `size ${soldOut[0].size}`} is back in stock</span>
          </button>
        </p>
      ) : !notify && chosen && chosen.stock <= 0 ? (
        <p className={styles.soldOutLine} role="status">
          <span>{system === 'one-size' ? 'This item' : `Size ${chosen.size}`} is sold out.</span>
        </p>
      ) : null}
    </div>
  )
}
