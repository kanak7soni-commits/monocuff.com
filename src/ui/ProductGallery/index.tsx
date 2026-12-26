'use client'

import Image from 'next/image'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { coverSizes, cropStyle } from '@/lib/images'
import { Icon } from '@/ui/Icon'
import { PatternPaper } from '@/ui/PatternPaper'
import { Typeset } from '@/ui/Typeset'
import { inSentence } from '@/ui/ShopTheLook/words'
import { arrangeGallery, CELL_FRAME, CELL_SIZES, cellSizes, frameKind, frameNames, photoPosition } from './layout'
import { Lightbox } from './Lightbox'
import styles from './ProductGallery.module.css'

export interface GalleryImage {
  src: string
  width: number
  height: number
  /** What is in the frame. */
  alt: string
  /** "The single-button cuff, close up." */
  caption?: string | null
  /** The point kept in view where the frame crops it ("50% 20%"); the centre when absent. */
  position?: string | null
  /** main, gallery, detail, alternate or flat (the technical drawing). */
  role?: string
}

export interface ProductGalleryProps {
  /** "The Oxford Shirt": names the gallery and the enlarged view ("Images of the Oxford Shirt"). */
  productName: string
  /** A different name for the gallery and the enlarged view, where a page shows two for one product. */
  label?: string
  /** In order; the first is the main photograph. */
  images: GalleryImage[]
  /** Added to the main photograph's caption: "The model is 5 ft 10 in (177 cm) and wears size S." */
  modelNote?: string | null
  /** Beside the technical drawing from 1080 px: the garment's measurements for a size. */
  flatAside?: ReactNode
  /** The image `sizes`; the default suits the product page's seven-of-twelve column. */
  sizes?: string
  className?: string
}

const DEFAULT_SIZES = CELL_SIZES
/** A landscape photograph across both columns. */
const WIDE_SIZES = '(min-width: 1440px) 760px, (min-width: 1080px) 54vw, (min-width: 768px) 48vw, calc(100vw - 68px)'
/** The only photograph: across both columns, and on a phone the whole width (no thumbnails beside it). */
const SINGLE_SIZES = '(min-width: 1440px) 760px, (min-width: 1080px) 54vw, (min-width: 768px) 48vw, 100vw'

function isSvg(src: string) {
  return src.toLowerCase().endsWith('.svg')
}

/**
 * What the frame shows in ink (its first sentence), then the rest and the model's height and
 * size in muted, as the boards set captions. A frame with no caption of its own keeps the model
 * note muted.
 */
function Caption({ text, note }: { text?: string | null; note?: string | null }) {
  const lead = text?.trim()
  const match = lead?.match(/^(.+?[.!?])(\s+[\s\S]*)?$/)
  return (
    <>
      {lead ? (
        <span className={styles.lead}>
          <Typeset text={match?.[1] ?? lead} />
        </span>
      ) : null}
      {match?.[2] ? <Typeset text={match[2]} /> : null}
      {note ? (lead ? ` ${note}` : note) : null}
    </>
  )
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * The product photographs. Phones and tablets (MProduct board): one photograph at a time, swiped
 * sideways, with a column of thumbnails and the position ("2 of 6"), which is announced. From
 * 1080 px (Product board): a two-column grid with captions, ending with the technical drawing on
 * pattern paper beside the measurements. Pressing any photograph opens it enlarged in a dialog
 * (Esc closes, arrow keys move).
 */
export function ProductGallery({
  productName,
  label,
  images: given,
  modelNote,
  flatAside,
  sizes = DEFAULT_SIZES,
  className,
}: ProductGalleryProps) {
  const name = label ?? `Images of ${inSentence(productName)}`
  const trackRef = useRef<HTMLDivElement>(null)
  const thumbsRef = useRef<HTMLDivElement>(null)
  const frameRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [current, setCurrent] = useState(0)
  const [spoken, setSpoken] = useState('')
  const [zoom, setZoom] = useState<number | null>(null)
  const frame = useRef(0)
  /** The photograph that had the focus as the shop's window or tab was left. */
  const leftOn = useRef<Element | null>(null)

  // Landscape photographs run across both columns from 1080 px; the drawing comes last, beside
  // the measurements when the photographs fill their rows (see ./layout).
  const { images, flatLayout } = arrangeGallery(given, Boolean(flatAside))
  const total = images.length
  const names = frameNames(images)
  const position = photoPosition(images, current)
  const mainIndex = Math.max(
    0,
    images.findIndex((image) => image.role === 'main'),
  )
  const wideSizes = sizes === DEFAULT_SIZES ? WIDE_SIZES : sizes
  // A single photograph takes the whole gallery: no thumbnail column beside it on a phone or a
  // tablet, both columns from 1080 px (at its own proportions), so no empty column sits beside it.
  const single = total === 1
  const singleSizes = sizes === DEFAULT_SIZES ? SINGLE_SIZES : sizes

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  function noteFor(index: number) {
    return index === mainIndex ? modelNote?.trim() || null : null
  }

  function captionFor(image: GalleryImage, index: number) {
    const parts = [image.caption?.trim(), noteFor(index)].filter(Boolean)
    return parts.length ? parts.join(' ') : null
  }

  function onScroll() {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      const track = trackRef.current
      if (!track || track.clientWidth === 0) return
      const index = Math.min(total - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth)))
      if (index !== current) {
        setCurrent(index)
        setSpoken(names[index] ?? '')
        keepThumbInView(index)
      }
    })
  }

  /** With more thumbnails than fit beside the photograph, scroll the column to the one shown. */
  function keepThumbInView(index: number) {
    const column = thumbsRef.current
    const thumb = column?.children[index]
    if (!column || !(thumb instanceof HTMLElement) || column.scrollHeight <= column.clientHeight) return
    // With the room its focus frame takes.
    const top = thumb.offsetTop - 4
    const foot = thumb.offsetTop + thumb.offsetHeight + 4
    if (top < column.scrollTop) column.scrollTo({ top })
    else if (foot > column.scrollTop + column.clientHeight) column.scrollTo({ top: foot - column.clientHeight })
  }

  function goTo(index: number) {
    const track = trackRef.current
    if (!track) return
    track.scrollTo({ left: index * track.clientWidth, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }

  /** The photograph that has the focus is the one on view: the browser itself leaves the slide before it there, of which a fraction of a pixel shows this one. */
  function bringIntoView(index: number) {
    const track = trackRef.current
    if (track && getComputedStyle(track).overflowX !== 'visible') track.scrollTo({ left: index * track.clientWidth, behavior: 'instant' })
  }

  function closeZoom(last: number) {
    setZoom(null)
    // Back to where the shopper was: on a phone, the slide they reached in the enlarged view.
    bringIntoView(last)
    // After the dialog has closed (the page behind is inert until then).
    requestAnimationFrame(() => frameRefs.current[last]?.focus())
  }

  if (total === 0) return null

  return (
    <section aria-label={name} className={[styles.gallery, single ? styles.single : null, className].filter(Boolean).join(' ')}>
      <div className={styles.stage}>
        <div ref={trackRef} className={styles.track} onScroll={onScroll}>
          {images.map((image, index) => {
            const kind = frameKind(image)
            const flat = kind === 'flat'
            const caption = captionFor(image, index)
            const picture = (
              <Image
                src={image.src} style={cropStyle(image)}
                width={image.width}
                height={image.height}
                alt={image.alt}
                sizes={single ? singleSizes : kind === 'wide' ? coverSizes(wideSizes, image, 3 / 2) : cellSizes(image, sizes)}
                className={flat ? styles.drawing : styles.photo}
                unoptimized={isSvg(image.src)}
                {...(index === 0 ? ({ preload: true, fetchPriority: 'high' } as const) : ({ loading: 'lazy' } as const))}
              />
            )
            return (
              <figure
                key={image.src}
                style={single ? ({ '--frame-ratio': `${image.width} / ${image.height}` } as CSSProperties) : undefined}
                className={[
                  styles.figure,
                  kind === 'wide' ? styles.wide : null,
                  flat ? styles.flatFigure : null,
                  flat && flatLayout === 'beside' ? styles.beside : null,
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <button
                  ref={(element) => {
                    frameRefs.current[index] = element
                  }}
                  type="button"
                  className={styles.frame}
                  onClick={() => setZoom(index)}
                  onFocus={({ currentTarget }) => {
                    // The browser gives it the focus again as the window or tab comes back: the photograph swiped to since stays.
                    if (leftOn.current !== currentTarget) bringIntoView(index)
                    leftOn.current = null
                  }}
                  onBlur={({ currentTarget }) => {
                    leftOn.current = document.activeElement === currentTarget ? currentTarget : null
                  }}
                  aria-haspopup="dialog"
                >
                  <span className="visually-hidden">
                    {flat ? 'Enlarge the technical drawing: ' : `Enlarge ${names[index]?.toLowerCase()}: `}
                  </span>
                  {flat ? <PatternPaper className={styles.paper}>{picture}</PatternPaper> : picture}
                  <span className={styles.enlarge} aria-hidden="true">
                    <Icon name="expand" size={18} strokeWidth={1.4} />
                  </span>
                </button>
                {caption && !(flat && flatLayout === 'beside') ? (
                  <figcaption className={styles.caption}>
                    <Caption text={image.caption} note={noteFor(index)} />
                  </figcaption>
                ) : null}
                {flat && flatLayout === 'beside' ? <div className={styles.aside}>{flatAside}</div> : null}
              </figure>
            )
          })}
          {flatLayout === 'below' ? <div className={`${styles.aside} ${styles.asideBelow}`}>{flatAside}</div> : null}
        </div>

        {total > 1 ? (
          <>
            <p className={styles.count} aria-hidden="true">
              {position ? (
                <>
                  <span className="num">{position.number}</span> of <span className="num">{position.of}</span>
                </>
              ) : (
                'Drawing'
              )}
            </p>
            <div ref={thumbsRef} role="group" aria-label="Images" className={styles.thumbs} data-fill={total >= 5 || undefined}>
              {images.map((image, index) => (
                <button
                  key={image.src}
                  type="button"
                  aria-label={names[index]}
                  aria-current={index === current ? 'true' : undefined}
                  onClick={() => goTo(index)}
                  className={styles.thumb}
                >
                  <Image
                    src={image.src} style={cropStyle(image)}
                    width={image.width}
                    height={image.height}
                    alt=""
                    sizes={coverSizes('38px', image, CELL_FRAME)}
                    loading="lazy"
                    unoptimized={isSvg(image.src)}
                    className={image.role === 'flat' ? `${styles.thumbImage} ${styles.thumbFlat}` : styles.thumbImage}
                  />
                </button>
              ))}
            </div>
          </>
        ) : null}
      </div>

      <p aria-live="polite" className="visually-hidden">
        {spoken}
      </p>

      <Lightbox
        label={name}
        images={images.map((image, index) => ({ ...image, caption: captionFor(image, index) }))}
        index={zoom}
        onIndexChange={setZoom}
        onClose={closeZoom}
      />
    </section>
  )
}

export { MeasurementsPanel, type MeasurementsPanelProps } from './MeasurementsPanel'
