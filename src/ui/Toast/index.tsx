'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type ReactNode } from 'react'
import { broughtAlong, carry } from '@/ui/after-update'
import { Icon } from '@/ui/Icon'
import { sayAloud } from '@/ui/say-aloud'
import { Typeset } from '@/ui/Typeset'
import styles from './Toast.module.css'
import { leaveOffer, useTabToOffer } from './useTabToOffer'

export interface ToastAction {
  /** "View bag", "Undo". */
  label: string
  /** Navigates; otherwise `onClick` runs. Either way the toast closes. */
  href?: string
  onClick?: () => void
}

export interface ToastOptions {
  /** The confirmation itself: "Added to your bag". */
  message: string
  /** A second line naming the item: "The Oxford Shirt, Sky, size M (40)". */
  detail?: string
  /** A small photograph of the item (44 × 66). Decorative: the detail line names the item. */
  image?: { src: string }
  action?: ToastAction
  /** `success` shows a check, `info` an information mark. Default `success`. */
  tone?: 'success' | 'info'
  /** How long it stays, in ms (6 s, or 10 s with an action). It waits while the pointer or focus is on it. */
  duration?: number
}

interface ToastRecord extends ToastOptions {
  id: number
}

const DEFAULT_DURATION = 6000
const OFFER_DURATION = 10_000
const MAX_VISIBLE = 3
const EMPTY: ToastRecord[] = []

/*
 * A small module store, so `toast()` works from any Client Component without a provider and a
 * single region renders the queue. On the server it is never written to.
 */
let records: ToastRecord[] = []
let regionOwner: symbol | null = null
let nextId = 1
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Show a toast. Returns its id, for `dismissToast`. It is read out with what it offers: a line that says the same for a screen reader is not needed beside it. */
export function toast(options: ToastOptions): number {
  const id = nextId++
  records = [...records, { ...options, id }].slice(-MAX_VISIBLE)
  const said = [options.message, options.detail, options.action?.label].filter((words) => words !== undefined)
  sayAloud(said.map((words) => words.replace(/[^.?]$/, '$&.')).join(' '))
  emit()
  return id
}

let inPlace: { words: ToastOptions; until: number } | null = null

/**
 * A confirmation that has taken the place of its form ("Your return is booked"): said in a message as well should the
 * page be loaded again right after it, for a new version of the shop (src/ui/after-update.ts).
 */
export function confirmedInPlace(words: ToastOptions) {
  inPlace = { words, until: Date.now() + 10_000 }
}

/** What is being said, for the page that takes this one's place: what a message offers to do there cannot be brought along. */
function saying(leaving: boolean): ToastOptions[] | null {
  const said = records.map(({ message, detail, image, tone, action }): ToastOptions => ({ message, detail, image, tone, action: action?.href ? { label: action.label, href: action.href } : undefined }))
  if (inPlace && !leaving && Date.now() < inPlace.until) said.push(inPlace.words)
  return said.length ? said : null
}

export function dismissToast(id: number) {
  const next = records.filter((record) => record.id !== id)
  if (next.length === records.length) return
  records = next
  emit()
}

/** `const { toast } = useToast()`; then `toast({ message: 'Added to your bag', action: { label: 'View bag', href: '/bag' } })`. */
export function useToast() {
  return { toast, dismiss: dismissToast }
}

/**
 * Renders the toasts, bottom centre (`toast` has each one read out); the next Tab goes to what the
 * newest one offers. Put it once in the root layout. A second region on the same page stays empty, so a page may include one safely.
 */
export function ToastRegion() {
  const [token] = useState(() => Symbol('toast-region'))
  const vacant = useSyncExternalStore(subscribe, () => regionOwner === null, () => true)
  const isOwner = useSyncExternalStore(subscribe, () => regionOwner === token, () => false)
  const list = useSyncExternalStore(subscribe, () => records, () => EMPTY)
  const regionRef = useRef<HTMLElement>(null)
  useTabToOffer(isOwner ? list.findLast((record) => record.action)?.id : undefined)

  useEffect(() => {
    if (regionOwner === null) {
      regionOwner = token
      emit()
    }
    return () => {
      if (regionOwner === token) {
        regionOwner = null
        emit()
      }
    }
  }, [token, vacant])

  useEffect(() => {
    broughtAlong<ToastOptions[]>('said')?.forEach(toast)
    return carry('said', saying)
  }, [])

  // Show the stack in the top layer (a manual popover) so it stays visible above an open drawer.
  const showing = isOwner && list.length > 0
  useEffect(() => {
    const region = regionRef.current
    if (!region || typeof region.showPopover !== 'function') return
    try {
      if (showing && !region.matches(':popover-open')) region.showPopover()
      if (!showing && region.matches(':popover-open')) region.hidePopover()
    } catch {
      // Popover unsupported or already in that state: the fixed position still applies.
    }
  }, [showing])

  if (!isOwner) return null

  // A named region landmark, so the toasts sit in a landmark and the name is allowed.
  return (
    <section ref={regionRef} popover="manual" className={styles.region} aria-label="Notifications">
      <ol className={styles.list}>
        {list.map((record) => (
          <ToastView key={record.id} record={record} />
        ))}
      </ol>
    </section>
  )
}

/** Convenience wrapper: renders its children and the toast region. */
export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <ToastRegion />
    </>
  )
}

function ToastView({ record }: { record: ToastRecord }) {
  const [paused, setPaused] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const duration = record.duration ?? (record.action ? OFFER_DURATION : DEFAULT_DURATION)

  useEffect(() => {
    if (paused || leaving) return
    const timer = window.setTimeout(() => setLeaving(true), duration)
    return () => window.clearTimeout(timer)
  }, [paused, leaving, duration])

  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => dismissToast(record.id), 160)
    return () => window.clearTimeout(timer)
  }, [leaving, record.id])

  function handleBlur(event: FocusEvent<HTMLLIElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false)
  }

  return (
    <li
      data-toast={record.id}
      className={record.image ? `${styles.toast} ${styles.withImage}` : styles.toast}
      data-leaving={leaving || undefined}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={handleBlur}
    >
      <ToastContent
        {...record}
        onDone={() => {
          leaveOffer()
          dismissToast(record.id)
        }}
      />
    </li>
  )
}

export interface ToastCardProps extends Omit<ToastOptions, 'duration'> {
  className?: string
}

/**
 * A toast drawn in place, without the timer or the live region: for the style guide and for
 * documentation. In the shop, call `toast()` instead.
 */
export function ToastCard({ className, ...options }: ToastCardProps) {
  const classes = [styles.toast, options.image ? styles.withImage : null, styles.still, className].filter(Boolean).join(' ')
  return (
    <div className={classes}>
      <ToastContent {...options} />
    </div>
  )
}

function ToastContent({ message, detail, image, action, tone, onDone }: ToastOptions & { onDone?: () => void }) {
  return (
    <>
      {image ? <Image src={image.src} alt="" width={44} height={55} sizes="44px" className={styles.thumb} /> : null}
      <div className={styles.text}>
        <p className={styles.message}>
          <Icon name={tone === 'info' ? 'info' : 'check-circle'} size={16} strokeWidth={1.4} className={styles.mark} />
          <Typeset text={message} />
        </p>
        {detail ? (
          <p className={styles.detail}>
            <Typeset text={detail} />
          </p>
        ) : null}
      </div>
      {action?.href?.startsWith('#') ? (
        // A part of this page, by the browser itself: a Link to the part already in the address goes nowhere.
        <a href={action.href} className={styles.action} onClick={onDone}>
          {action.label}
        </a>
      ) : action?.href ? (
        <Link href={action.href} className={styles.action} onClick={onDone}>
          {action.label}
        </Link>
      ) : action ? (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            action.onClick?.()
            onDone?.()
          }}
        >
          {action.label}
        </button>
      ) : null}
    </>
  )
}
