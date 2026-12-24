'use client'

import { getImageProps } from 'next/image'
import type { CSSProperties } from 'react'
import { Typeset } from '@/ui/Typeset'
import styles from './ColourPicker.module.css'

export interface ColourOption {
  id: number
  /** "Ink" */
  name: string
  /** The dye, for the swatch tint. */
  hex: string
  /** Every size in this colour has gone. */
  soldOut?: boolean
}

export interface ColourPickerProps {
  colours: ColourOption[]
  /** The id of the colour shown. */
  value: number
  onChange: (id: number) => void
  /** The fabric's photographed swatch (`product.fabric.swatchImage`); each colour tints it. */
  swatchImage?: string | null
  className?: string
}

/** Half the width the picture is drawn at on a screen of twice the density: a swatch shows a piece of it, 420 px wide (.cloth). */
const CLOTH = 414

/** The fabric's photograph as the swatches need it, through the image service: as it was uploaded, it is up to thirty times as heavy. */
const clothPicture = (src: string) => getImageProps({ src, alt: '', width: CLOTH, height: CLOTH, quality: 60 }).props.src

function Check() {
  return (
    <span className={styles.check} aria-hidden="true">
      <svg width="10" height="10" viewBox="0 0 12 12" focusable="false">
        <path d="M2 6.2 4.8 9 10 3.4" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    </span>
  )
}

/**
 * Named swatches of the fabric with a pinked lower edge, in a fieldset whose legend names the
 * colour shown ("Colour: Ink"). Each swatch is a button with a pressed state; the chosen one has
 * an ink border and a check, so the state never rests on colour alone. A product made in one
 * colour shows its swatch without a control.
 */
export function ColourPicker({ colours, value, onChange, swatchImage, className }: ColourPickerProps) {
  const chosen = colours.find((c) => c.id === value) ?? colours[0]
  if (!chosen) return null
  const cloth = (colour: ColourOption) =>
    ({
      '--dye': colour.hex,
      ...(swatchImage ? { '--cloth': `url("${clothPicture(swatchImage)}")` } : {}),
    }) as CSSProperties

  const classes = className ? `${styles.picker} ${className}` : styles.picker
  const legend = (
    <>
      Colour:{' '}
      <span className={styles.value}>
        <Typeset text={chosen.name} />
      </span>
    </>
  )

  // One colour: nothing to choose, so a plain line and the swatch rather than an empty group.
  if (colours.length === 1) {
    return (
      <div className={classes}>
        <p className={styles.legend}>{legend}</p>
        <div className={`${styles.swatch} ${styles.chosen} ${styles.only}`}>
          <span className={styles.cloth} style={cloth(chosen)} aria-hidden="true" />
          <span className={styles.name} aria-hidden="true">
            <Typeset text={chosen.name} />
          </span>
          <Check />
        </div>
      </div>
    )
  }

  return (
    <fieldset className={classes}>
      <legend className={styles.legend}>{legend}</legend>
      <div className={styles.list}>
        {colours.map((colour) => {
          const pressed = colour.id === chosen.id
          return (
            <button
              key={colour.id}
              type="button"
              aria-pressed={pressed}
              onClick={() => onChange(colour.id)}
              className={[styles.swatch, pressed ? styles.chosen : null, colour.soldOut ? styles.soldOut : null]
                .filter(Boolean)
                .join(' ')}
            >
              <span className={styles.cloth} style={cloth(colour)} aria-hidden="true" />
              <span className={styles.name}>
                <Typeset text={colour.name} />
                {colour.soldOut ? (
                  <span className={styles.note}>
                    <span className="visually-hidden">, </span>Sold out
                  </span>
                ) : null}
              </span>
              {pressed ? <Check /> : null}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}
