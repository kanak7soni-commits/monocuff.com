'use client'

import {
  useEffect,
  useId,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react'
import { Icon } from '@/ui/Icon'
import { holdPage } from '@/ui/hold-page'
import { followsLinkHere } from '@/ui/link-click'
import { Selvedge } from '@/ui/Selvedge'
import { Typeset } from '@/ui/Typeset'
import { useWhenHidden } from '@/ui/useWhenHidden'
import styles from './Drawer.module.css'

export interface DrawerProps {
  open: boolean
  /** Which opening it is, where another drawer may stand in for this one while it is hidden (the size guide): one opened since its page was left stays open. */
  opening?: number
  /** Called for the close button, Esc and a press on the scrim. Set `open` to false in response. */
  onClose: () => void
  /**
   * Called once it has closed, slid away and handed focus back to the control that opened it, or been taken off the page:
   * only then can focus go on to a field outside it. How long that takes depends on the device, so never wait a time for it.
   */
  onClosed?: () => void
  /** Closes it when a link inside is followed to the page already open; its owner closes it when the page changes. */
  closeOnLinkHere?: boolean
  /** The drawer's heading ("Your bag (2)", "Filter and sort"); also its accessible name. */
  title: string
  /** `bottom` becomes a bottom sheet on phones and a right-hand drawer from 768 px; `left` slides in from the left (the phone menu). */
  side?: 'right' | 'bottom' | 'left'
  /** Width in px from 768 px up (default 480). Phones always get the full width. */
  width?: number
  children: ReactNode
  /** Sticky actions under the scrolling body ("Go to checkout", "Show 18 items"). */
  footer?: ReactNode
  /** The id of another element to name the dialog by, instead of the title. */
  labelledBy?: string
  /** A mark before the title, such as the green check in "Added to your bag". */
  titleIcon?: ReactNode
  /** Spoken name of the close button. Default "Close". */
  closeLabel?: string
  /**
   * `plain` (default): a bare 44 px close button. `outlined`: a 44 px square with a thread border,
   * as on the SizeGuide board.
   */
  closeStyle?: 'plain' | 'outlined'
  /**
   * Replaces the title row (the phone menu's "Close, wordmark, Bag" bar). The title is then
   * visually hidden but still names the dialog; the custom header must offer its own close button.
   */
  header?: ReactNode
  /** A muted line under the title ("The Oxford Shirt" under "Size guide"); it also describes the dialog. */
  subtitle?: string
  className?: string
  /** Extra class on the title row (for example the size guide's wider padding). */
  headerClassName?: string
  /** Extra class on the scrolling body (for example a different ground or padding). */
  bodyClassName?: string
  /** Extra class on the sticky footer. */
  footerClassName?: string
  /**
   * Where focus goes on closing when the control that opened the drawer is no longer on the page
   * (the header's Account button becomes a link once the customer signs in inside the drawer).
   */
  returnFocusRef?: RefObject<HTMLElement | null>
}

const FOCUSABLE = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  'iframe',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

/** The control each drawer was opened with, kept after it has closed: a drawer opened from inside it needs it still. */
const openers = new WeakMap<Element, HTMLElement>()

/** Where the focus goes when a drawer closes. One opened from inside another that has closed since (the bag, after "Shop the look") goes back to where that one was opened. */
function openerOf(dialog: Element): HTMLElement | null {
  const passed = new Set<Element>()
  for (let from: Element | null = dialog; from && !passed.has(from); ) {
    passed.add(from)
    const opener = openers.get(from)
    if (!opener || isDrawn(opener)) return opener ?? null
    from = opener.closest('dialog')
  }
  return null
}

/** Whether the window has a place for it: a part of the page for phones alone has none in a wide one. */
const isDrawn = (element: Element) => element.getClientRects().length > 0

/**
 * A modal drawer on the native `<dialog>` (`showModal`): the page behind is inert, focus is kept
 * inside, Esc and a press on the scrim close it, page scroll is locked and focus returns to the
 * control that opened it. It slides in (240 ms) and then the thread runs along its top
 * edge (320 ms); with reduced motion it appears with the thread already drawn.
 */
export function Drawer({
  open,
  opening = 0,
  onClose,
  onClosed,
  closeOnLinkHere = false,
  title,
  side = 'right',
  width = 480,
  children,
  footer,
  labelledBy,
  titleIcon,
  closeLabel = 'Close',
  closeStyle = 'plain',
  header,
  subtitle,
  className,
  headerClassName,
  bodyClassName,
  footerClassName,
  returnFocusRef,
}: DrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const shownRef = useRef(false)
  const pressStartedOnScrim = useRef(false)
  const titleId = useId()
  // The router keeps the page that was left as it was: with its size guide open, put away on a phone with Back, or with
  // the bag open behind "Go to checkout". It stood open again over the page opened next.
  const leftOpen = useRef<number | null>(null)
  useWhenHidden(() => {
    leftOpen.current = open ? opening : null
  })

  /** Lets go of the page behind. */
  const letGo = useRef<(() => void) | null>(null)
  // As its owner last gave it: the effect that closes it may be older.
  const afterwards = useRef(onClosed)
  useEffect(() => {
    afterwards.current = onClosed
  }, [onClosed])

  function finishClose(dialog: HTMLDialogElement) {
    if (!shownRef.current) return
    shownRef.current = false
    dialog.removeAttribute('data-state')
    if (dialog.open) dialog.close()
    letGo.current?.()
    const target = openerOf(dialog) ?? returnFocusRef?.current
    if (target?.isConnected) target.focus({ preventScroll: true })
    afterwards.current?.()
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const wasLeft = leftOpen.current === opening
    leftOpen.current = null

    if (open) {
      if (wasLeft) return onClose()
      if (!shownRef.current) {
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) openers.set(dialog, document.activeElement)
        else openers.delete(dialog)
        shownRef.current = true
        if (!dialog.open) dialog.showModal()
        letGo.current = holdPage()
        // showModal focuses the first control; a field marked data-autofocus takes precedence.
        dialog.querySelector<HTMLElement>('[data-autofocus], [autofocus]')?.focus()
      }
      dialog.setAttribute('data-state', 'open')
      return
    }

    if (!shownRef.current) return
    const finish = () => finishClose(dialog)
    if (!isDrawn(dialog)) return finish()
    dialog.setAttribute('data-state', 'closing')
    const onAnimationEnd = (event: AnimationEvent) => {
      if (event.target === panelRef.current) finish()
    }
    dialog.addEventListener('animationend', onAnimationEnd)
    const fallback = window.setTimeout(finish, 400)
    return () => {
      dialog.removeEventListener('animationend', onAnimationEnd)
      window.clearTimeout(fallback)
    }
    // finishClose reads only refs, and onClose is asked for as the page is shown again: the effect needs to rerun only when `open` changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // The phone menu is not drawn beside the wide header. Left open as a tablet is turned, it would still hold the page
  // behind it: nothing would answer a finger, with nothing to be seen.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || !open) return
    const size = new ResizeObserver(() => {
      // One taken off the page is not drawn either, and is measured a last time before it is closed: the size guide of a buy
      // box that has just given its place to the one with the live stock, which shows the guide itself.
      if (dialog.isConnected && dialog.open && !isDrawn(dialog)) onClose()
    })
    size.observe(dialog)
    return () => size.disconnect()
  }, [open, onClose])

  // If the drawer unmounts while open, release the scroll lock and return focus.
  useEffect(() => {
    const dialog = dialogRef.current
    return () => {
      if (dialog) finishClose(dialog)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on unmount
  }, [])

  /** Its owner has closed it already while it slides away: Esc then, or a press beside it, closes nothing more. */
  function leave() {
    if (open) onClose()
  }

  /**
   * While it slides away it takes no more presses: Enter pressed on after a step had been done sent its form once more,
   * and the delivery attempt was recorded twice. (Another drawer opened from inside this one passes its events here too.)
   */
  function passOver(event: SyntheticEvent<HTMLDialogElement>) {
    if (open || !event.currentTarget.contains(event.target as Node)) return
    event.preventDefault()
    event.stopPropagation()
  }

  function handleCancel(event: SyntheticEvent<HTMLDialogElement>) {
    // Esc: keep the dialog open for the exit animation and let the owner close it.
    event.preventDefault()
    leave()
  }

  function handleNativeClose(event: SyntheticEvent<HTMLDialogElement>) {
    // The browser closed the dialog itself (for example a second Esc): bring the owner into line.
    // The close event is queued, so a drawer mounted already open can see one from React's
    // development remount after it has been shown again; a dialog that is open now is left alone.
    if (shownRef.current && !event.currentTarget.open) {
      finishClose(event.currentTarget)
      leave()
    }
  }

  function handlePointerDown(event: PointerEvent<HTMLDialogElement>) {
    pressStartedOnScrim.current = event.target === event.currentTarget
  }

  function handleClick(event: MouseEvent<HTMLDialogElement>) {
    // Only a press that starts and ends on the scrim closes; dragging out of a field does not.
    if (event.target === event.currentTarget && pressStartedOnScrim.current) onClose()
    else if (closeOnLinkHere && followsLinkHere(event)) onClose()
    pressStartedOnScrim.current = false
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab' || !panelRef.current) return
    const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (element) => isDrawn(element) && !element.closest('[inert]'),
    )
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (!first || !last) {
      event.preventDefault()
      return
    }
    const active = document.activeElement
    if (event.shiftKey && (active === first || !panelRef.current.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (active === last || !panelRef.current.contains(active))) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={className ? `${styles.dialog} ${className}` : styles.dialog}
      data-side={side}
      aria-labelledby={labelledBy ?? titleId}
      aria-describedby={subtitle && !header ? `${titleId}-subtitle` : undefined}
      onCancel={handleCancel}
      onClose={handleNativeClose}
      onPointerDown={handlePointerDown}
      onClickCapture={passOver}
      onSubmitCapture={passOver}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <div ref={panelRef} className={styles.panel} style={{ '--drawer-width': `${width}px` } as CSSProperties}>
        <div className={styles.edge}>
          <Selvedge />
        </div>
        {header ? (
          <>
            <h2 id={titleId} className="visually-hidden">
              <Typeset text={title} />
            </h2>
            {header}
          </>
        ) : (
          <div className={headerClassName ? `${styles.header} ${headerClassName}` : styles.header}>
            {subtitle ? (
              <div className={styles.heading}>
                <h2 id={titleId} className={styles.title}>
                  {titleIcon}
                  <Typeset text={title} />
                </h2>
                <p id={`${titleId}-subtitle`} className={styles.subtitle}>
                  <Typeset text={subtitle} />
                </p>
              </div>
            ) : (
              <h2 id={titleId} className={styles.title}>
                {titleIcon}
                <Typeset text={title} />
              </h2>
            )}
            <button
              type="button"
              className={closeStyle === 'outlined' ? `${styles.close} ${styles.outlined}` : styles.close}
              aria-label={closeLabel}
              onClick={onClose}
            >
              <Icon name="close" size={closeStyle === 'outlined' ? 16 : 18} />
            </button>
          </div>
        )}
        <div className={bodyClassName ? `${styles.body} ${bodyClassName}` : styles.body}>{children}</div>
        {footer ? <div className={footerClassName ? `${styles.footer} ${footerClassName}` : styles.footer}>{footer}</div> : null}
      </div>
    </dialog>
  )
}
