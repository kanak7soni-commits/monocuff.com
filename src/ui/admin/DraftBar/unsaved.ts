'use client'

import { useSyncExternalStore } from 'react'

/*
 * Whether something on the screen shown now is unsaved. Each LeaveGuard that holds changes says so,
 * and the steps on the same screen that stand outside its form ask: changing the web address, Restore in
 * History and restoring a version open the screen anew, so what was typed would be lost, or refused
 * as somebody else's change when it is saved.
 */

const holding = new Set<symbol>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** A form of the screen holds changes, until what this answers is called (LeaveGuard). */
export function holdUnsaved(): () => void {
  const held = Symbol('unsaved')
  const tell = () => listeners.forEach((listener) => listener())
  holding.add(held)
  tell()
  return () => {
    holding.delete(held)
    tell()
  }
}

/** Whether a form of the screen shown now holds changes that are not saved. */
export function useUnsavedOnScreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => holding.size > 0,
    () => false,
  )
}
