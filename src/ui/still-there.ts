/*
 * An answer can come once whoever waited for it has gone on: typing the delivery address while a discount code is
 * looked up, the stock of the next size while the last is saved, choosing a size while a PIN code is checked. To move
 * the focus then, as is right for whoever waited, sends what is typed to nowhere, or into another field, puts a phone's
 * keyboard away and takes the page elsewhere. So an answer moves the focus only for someone who is still there:
 *
 *   const there = sentFrom(form.current)     // as it is sent
 *   …
 *   if (there()) field.focus()               // once the answer has been drawn
 *
 * Whoever has gone on is told in another way: a field's problem and a message are read out by themselves, and
 * `sayAloud` (say-aloud.ts) reads out words that otherwise only the focus would.
 */

/** To be seen: not in a dialog that is closed, though it may still be sliding away. */
export const isShown = (element: Element): boolean => element.isConnected && element.getClientRects().length > 0 && !element.closest('dialog:not([open])')

/** The focus is on nothing, or on something no longer to be seen. */
export function isNowhere(): boolean {
  const { activeElement } = document
  return !activeElement || activeElement === document.body || !isShown(activeElement)
}

/** Where the page itself put the focus, as what had it was gone (keep-focus.ts). */
let placed: Element | null = null

export function placedOn(element: Element | null): void {
  placed = element
}

/**
 * The focus is in this part of the page (for a form, also on the button that sends it, wherever that stands), on
 * nothing, or where the page itself put it: on a heading, a row, a message, the card now in the place of the one removed.
 */
export function stillIn(part?: Element | null): boolean {
  if (isNowhere()) return true
  const at = document.activeElement as HTMLButtonElement
  return at === placed || at.tabIndex < 0 || Boolean(part && (part.contains(at) || at.form === part))
}

const TYPED_IN = 'textarea, select, input:not([type="checkbox"], [type="radio"], [type="file"], [type="submit"], [type="button"])'

/**
 * Asked as something is sent: what it returns says, whenever it is called, whether the focus is still on what was pressed, or
 * in this part. In another field of a long form somebody is typing already: the rest of the words would go to the one with the problem.
 */
export function sentFrom(part?: Element | null): () => boolean {
  const pressed = document.activeElement
  return () => {
    const at = document.activeElement
    return at === pressed || (stillIn(part) && (isNowhere() || at === placed || !at!.matches(TYPED_IN)))
  }
}
