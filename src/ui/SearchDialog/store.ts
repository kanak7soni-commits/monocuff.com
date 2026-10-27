'use client'

import { useSyncExternalStore } from 'react'

/*
 * Whether the search dialog is open. A tiny module store, so the header buttons, the phone
 * menu and the "/" shortcut can open the one dialog without a provider.
 */

let open = false
let opener: HTMLElement | null = null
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

/**
 * Opens the search dialog. When it closes, focus returns to `from` (the control pressed), or else
 * to whatever was focused. Safari does not focus a button when it is clicked, so header controls
 * pass themselves.
 */
export function openSearch(from?: HTMLElement | null) {
  if (open) return
  opener = from ?? (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null)
  open = true
  emit()
}

export function closeSearch() {
  if (!open) return
  open = false
  emit()
}

/** The control to return focus to, taken once. */
export function takeOpener(): HTMLElement | null {
  const element = opener
  opener = null
  return element
}

export function useSearchOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  )
}
