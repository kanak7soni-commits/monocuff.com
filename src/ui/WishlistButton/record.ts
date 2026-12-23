/*
 * One shared record of what is in the wishlist, so that every heart for a product in the same colour agrees:
 * the card in a rail, the buy box and the phone's sticky bar. `WishlistSync` seeds it with what the viewer
 * has saved (read at request time, inside Suspense); a press updates it at once. Entries go by `wishlistKey`.
 */
let seeded: ReadonlySet<string> | null = null
const overrides = new Map<string, boolean>()
const pending = new Set<string>()
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Whether it is in the wishlist, as far as this page knows: undefined until the record is seeded. */
export function knownState(key: string): boolean | undefined {
  return overrides.get(key) ?? seeded?.has(key)
}

function setKnown(key: string, value: boolean) {
  overrides.set(key, value)
  emit()
}

/** Fresh data from the server wins, except for a press still on its way. */
export function seed(keys: readonly string[]) {
  seeded = new Set(keys)
  for (const key of [...overrides.keys()]) if (!pending.has(key)) overrides.delete(key)
  emit()
}

/**
 * A press: what it asks for is shown at once, then sent. Refused, it is not saved; not answered, it is as it
 * was before. Null, and nothing sent, while an earlier press for the same product and colour is on its way,
 * whichever of its hearts was pressed.
 */
export async function ask<Answer extends { ok: boolean }>(key: string, wanted: boolean, send: () => Promise<Answer>): Promise<Answer | null> {
  if (pending.has(key)) return null
  pending.add(key)
  const before = knownState(key) ?? !wanted
  setKnown(key, wanted)
  try {
    const answer = await send()
    if (!answer.ok) setKnown(key, false)
    return answer
  } catch (error) {
    setKnown(key, before)
    throw error
  } finally {
    pending.delete(key)
  }
}
