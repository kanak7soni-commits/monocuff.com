'use client'

import Image from 'next/image'
import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type SyntheticEvent } from 'react'
import { Icon } from '@/ui/Icon'
import type { GalleryImage } from './index'
import { frameNames } from './layout'
import styles from './ProductGallery.module.css'

interface LightboxProps {
  /** "Images of the Oxford Shirt" */
  label: string
  /** Captions already joined with the model note. */
  images: GalleryImage[]
  /** The photograph shown, or null when closed. */
  index: number | null
  onIndexChange: (index: number) => void
  /** Called with the photograph last shown, so the gallery can return focus to it. */
  onClose: (last: number) => void
}

const SWIPE = 48

/** Whether two fingers have enlarged the page: one then moves the photograph about, and is no swipe to the next. */
const isEnlarged = () => (window.visualViewport?.scale ?? 1) > 1.01
function onEnlarge(changed: () => void) {
  window.visualViewport?.addEventListener('resize', changed)
  return () => window.visualViewport?.removeEventListener('resize', changed)
}

/**
 * The enlarged view (Product board): a modal dialog on the inverse ground with the position,
 * previous and next, the photograph at the largest size that fits, and its caption. Esc closes,
 * the arrow keys and a swipe move, and Tab stays inside. Two fingers enlarge the photograph further.
 */
export function Lightbox({ label, images, index, onIndexChange, onClose }: LightboxProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const pointerStart = useRef<number | null>(null)
  const enlarged = useSyncExternalStore(onEnlarge, isEnlarged, () => false)
  const open = index !== null
  const total = images.length
  const image = index !== null ? images[index] : undefined
  const name = index !== null ? (frameNames(images)[index] ?? '') : ''

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || !open) return
    if (!dialog.open) dialog.showModal()
    closeRef.current?.focus()
    // The page behind does not scroll while the photograph is enlarged.
    const html = document.documentElement
    const before = html.style.overflow
    html.style.overflow = 'hidden'
    return () => {
      html.style.overflow = before
      if (dialog.open) dialog.close()
    }
  }, [open])

  function step(by: number) {
    if (index === null || total < 2) return
    onIndexChange((index + by + total) % total)
  }

  function close() {
    if (index !== null) onClose(index)
  }

  function onCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault()
    close()
  }

  function onNativeClose() {
    // Closed by the browser rather than by us: bring the gallery into line.
    if (index !== null) onClose(index)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      step(1)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      step(-1)
    } else if (event.key === 'Tab') {
      const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled])'))
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (!first || !last) return
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    pointerStart.current = event.clientX
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (pointerStart.current === null) return
    const moved = event.clientX - pointerStart.current
    pointerStart.current = null
    if (Math.abs(moved) >= SWIPE && !isEnlarged()) step(moved < 0 ? 1 : -1)
  }

  return (
    <dialog
      ref={dialogRef}
      className={`${styles.lightbox} inverse`}
      aria-label={label}
      onCancel={onCancel}
      onClose={onNativeClose}
      onKeyDown={onKeyDown}
    >
      {image && index !== null ? (
        <div className={styles.zoomPanel}>
          <div className={styles.zoomBar}>
            <p className={styles.zoomCount}>
              <Figures text={name} />
            </p>
            <button ref={closeRef} type="button" className={styles.zoomButton} aria-label="Close" onClick={close}>
              <Icon name="close" size={16} strokeWidth={1.4} />
            </button>
          </div>
          <div className={styles.zoomBody}>
            {total > 1 ? (
              <button type="button" className={`${styles.zoomButton} ${styles.zoomStep}`} aria-label="Previous" onClick={() => step(-1)}>
                <Icon name="chevron-left" size={18} strokeWidth={1.4} />
              </button>
            ) : (
              <span />
            )}
            <div
              className={image.role === 'flat' ? `${styles.zoomStage} ${styles.zoomFlat}` : styles.zoomStage}
              data-enlarged={enlarged || undefined}
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp}
              onPointerCancel={() => (pointerStart.current = null)}
            >
              <Image
                key={image.src}
                src={image.src}
                width={image.width}
                height={image.height}
                alt={image.alt}
                // Landscape screens fit the photograph to the height, so ask for that width only.
                sizes={`(orientation: landscape) ${Math.ceil((85 * image.width) / image.height)}vh, 100vw`}
                quality={90}
                loading="eager"
                unoptimized={image.src.toLowerCase().endsWith('.svg')}
                className={styles.zoomImage}
                draggable={false}
              />
            </div>
            {total > 1 ? (
              <button type="button" className={`${styles.zoomButton} ${styles.zoomStep}`} aria-label="Next" onClick={() => step(1)}>
                <Icon name="chevron-right" size={18} strokeWidth={1.4} />
              </button>
            ) : (
              <span />
            )}
          </div>
          <p className={styles.zoomCaption}>{image.caption ?? ''}</p>
          <p aria-live="polite" className="visually-hidden">
            {`${name}. ${image.alt}`}
          </p>
        </div>
      ) : null}
    </dialog>
  )
}

/** "Image 2 of 5" with its digits in tabular figures. */
function Figures({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\d+)/).map((part, i) =>
        /^\d+$/.test(part) ? (
          <span key={i} className="num">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  )
}
