import type { MouseEvent } from 'react'

/**
 * Whether a press follows a link to the page already open: another search, a product in another colour, or the page as it
 * is. A drawer or dialog that closes once the page changes would then stay open over it, so it closes at once. A
 * link opened in another tab leaves this one as it is.
 */
export function followsLinkHere(event: MouseEvent<HTMLElement>): boolean {
  const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href]')
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
  return link.target !== '_blank' && link.origin === window.location.origin && link.pathname === window.location.pathname
}
