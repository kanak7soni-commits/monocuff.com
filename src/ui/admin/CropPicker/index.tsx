'use client'

import Image from 'next/image'
import { useId, useRef, type PointerEvent } from 'react'
import { Button } from '@/ui/Button'
import styles from './CropPicker.module.css'

/** A frame the photograph is shown in on the shop: what it is called and its shape (width ÷ height). */
export interface CropFrame {
  label: string
  aspect: number
}

export interface CropPickerProps {
  /** "Where it is cropped". */
  legend: string
  /** The photograph (its address, and its size when known). */
  photo: { src: string; width?: number; height?: number } | null
  /** The point kept in view, as stored: "50% 60%" (across, then down). */
  value: string | undefined
  onChange: (next: string) => void
  /** The frames the shop shows it in, each previewed with the crop. */
  frames: readonly CropFrame[]
  /** Where the shop crops it when nothing is chosen ("50% 50%", the centre). */
  fallback?: string
  error?: string
}

const POSITION = /^(\d{1,3})% (\d{1,3})%$/

function parse(value: string | undefined, fallback: string): [number, number] {
  const match = POSITION.exec(value ?? '') ?? POSITION.exec(fallback) ?? ['', '50', '50']
  return [Math.min(100, Number(match[1])), Math.min(100, Number(match[2]))]
}

/** "Centre", "Left edge", "30% from the left": a slider's value in words. */
function across(x: number): string {
  if (x === 50) return 'Centre'
  if (x === 0) return 'Left edge'
  if (x === 100) return 'Right edge'
  return x < 50 ? `${x}% from the left` : `${100 - x}% from the right`
}

function down(y: number): string {
  if (y === 50) return 'Middle'
  if (y === 0) return 'Top edge'
  if (y === 100) return 'Bottom edge'
  return y < 50 ? `${y}% from the top` : `${100 - y}% from the bottom`
}

/**
 * Where a photograph is cropped when a frame on the shop is another shape: the whole photograph
 * with the point kept in view marked on it (pressing the photograph moves the point there), the
 * frames the shop shows it in, each cropped as it will be, and two sliders for the keyboard ("From
 * left to right", "From top to bottom") with their values in words. Stored as a CSS position
 * ("50% 60%"), which the shop gives the photograph.
 */
export function CropPicker({ legend, photo, value, onChange, frames, fallback = '50% 50%', error }: CropPickerProps) {
  const id = useId()
  const [x, y] = parse(value, fallback)
  const position = `${x}% ${y}%`
  const area = useRef<HTMLDivElement>(null)

  if (!photo?.src) return null
  const width = photo.width ?? 1200
  const height = photo.height ?? 800

  function pointAt(event: PointerEvent<HTMLDivElement>) {
    // Read-only (inside a disabled form part, as an assistant sees the editor): the sliders are off, so is this.
    if (area.current?.closest('fieldset[disabled]')) return
    const box = area.current?.getBoundingClientRect()
    if (!box || box.width === 0 || box.height === 0) return
    const nx = Math.round(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * 100)
    const ny = Math.round(Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)) * 100)
    onChange(`${nx}% ${ny}%`)
  }

  return (
    <fieldset className={styles.crop} aria-describedby={`${id}-hint`}>
      <legend className={styles.legend}>{legend}</legend>
      <p id={`${id}-hint`} className={styles.hint}>
        Where the photograph is cut when a frame is another shape. Press the photograph on the part to keep in view, or use the sliders.
      </p>
      <div className={styles.layout}>
        <div className={styles.whole}>
          {/* Pointer users press the photograph; the sliders below do the same from the keyboard. */}
          <div ref={area} className={styles.area} onPointerDown={pointAt} aria-hidden="true">
            <Image src={photo.src} width={width} height={height} alt="" sizes="240px" quality={60} className={styles.wholeImage} draggable={false} />
            <span className={styles.marker} style={{ left: `${x}%`, top: `${y}%` }} />
          </div>
          <p className={styles.caption}>The whole photograph</p>
        </div>
        <div className={styles.frames}>
          {frames.map((frame) => (
            <figure key={frame.label} className={styles.frame}>
              <div className={styles.frameBox} style={{ aspectRatio: String(frame.aspect) }}>
                <Image src={photo.src} width={width} height={height} alt="" sizes="200px" quality={60} className={styles.frameImage} style={{ objectPosition: position }} />
              </div>
              <figcaption className={styles.caption}>{frame.label}</figcaption>
            </figure>
          ))}
        </div>
      </div>
      <div className={styles.sliders}>
        <label className={styles.slider} htmlFor={`${id}-x`}>
          <span className={styles.sliderLabel}>From left to right</span>
          <input
            id={`${id}-x`}
            type="range"
            min={0}
            max={100}
            step={1}
            value={x}
            aria-valuetext={across(x)}
            onChange={(e) => onChange(`${e.target.value}% ${y}%`)}
            className={styles.range}
          />
          <span className={styles.sliderValue} aria-hidden="true">
            {across(x)}
          </span>
        </label>
        <label className={styles.slider} htmlFor={`${id}-y`}>
          <span className={styles.sliderLabel}>From top to bottom</span>
          <input
            id={`${id}-y`}
            type="range"
            min={0}
            max={100}
            step={1}
            value={y}
            aria-valuetext={down(y)}
            onChange={(e) => onChange(`${x}% ${e.target.value}%`)}
            className={styles.range}
          />
          <span className={styles.sliderValue} aria-hidden="true">
            {down(y)}
          </span>
        </label>
        <Button type="button" variant="text" onClick={() => onChange('50% 50%')} disabled={x === 50 && y === 50}>
          Keep the centre in view
        </Button>
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}
