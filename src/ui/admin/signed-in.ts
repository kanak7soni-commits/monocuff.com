'use client'

import { useEffect, useSyncExternalStore } from 'react'

/*
 * Who is signed in, for what the office keeps in a browser that several people may use (KeptWords): the
 * header says so on every page, once it has streamed in. Signing out loads a page afresh, so nobody's
 * name stays for the next person.
 */

let person: string | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Says who is signed in: rendered by the office's header. */
export function SignedIn({ id }: { id: string }) {
  useEffect(() => {
    if (person === id) return
    person = id
    listeners.forEach((listener) => listener())
  }, [id])
  return null
}

/** The id of the staff member signed in; null until the header has said it. */
export function useSignedIn(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => person,
    () => null,
  )
}
