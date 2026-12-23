import { useSyncExternalStore } from 'react'
import { isPinCode } from '@/lib/pin-code'
import { store } from '@/theme/store'

/**
 * The PIN code the customer checked last: on a product page, or for the delivery address at checkout. It is
 * kept in this browser (localStorage, under store.storageKeys.pin). Every product page, the bag and its
 * drawer give their delivery dates for it, and it starts the address of a customer with none saved.
 */

const KEY = store.storageKeys.pin

/** Held for this visit instead, while the browser stores nothing (some private windows). */
let unstored: string | null = null

const listeners = new Set<() => void>()

/** Tells every part of this page at once; the browser tells the other tabs. */
export function rememberPin(pin: string) {
  try {
    window.localStorage.setItem(KEY, pin)
    unstored = null
  } catch {
    unstored = pin
  }
  for (const listener of listeners) listener()
}

export function rememberedPin(): string | null {
  if (unstored) return unstored
  try {
    const value = window.localStorage.getItem(KEY)
    return value && isPinCode(value) ? value : null
  } catch {
    return null
  }
}

export function subscribe(onChange: () => void) {
  listeners.add(onChange)
  window.addEventListener('storage', onChange)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener('storage', onChange)
  }
}

/**
 * The PIN code to give delivery dates for: the one checked last in this browser, else the one of a signed-in
 * customer's saved address, else none (null). Undefined while the browser has not been asked.
 */
export function deliveryPin(remembered: string | null | undefined, savedPin: string | null | undefined): string | null | undefined {
  if (remembered === undefined) return undefined
  return remembered ?? (savedPin && isPinCode(savedPin) ? savedPin : null)
}

/** `deliveryPin` as it stands, for a component: undefined on the server and in the first render, which cannot know. */
export function useDeliveryPin(savedPin: string | null | undefined): string | null | undefined {
  return deliveryPin(
    useSyncExternalStore<string | null | undefined>(subscribe, rememberedPin, () => undefined),
    savedPin,
  )
}
