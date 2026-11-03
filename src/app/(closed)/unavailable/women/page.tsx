import { notFound } from 'next/navigation'

/**
 * /unavailable/women: what src/proxy.ts answers an address of the women side with while it is off
 * (spec/SIDES.md §10.4). The page itself is always not found, so the answer is a 404 from the first
 * byte; its not-found.tsx says why. The address is not one the proxy lets through on its own
 * (`unavailable` is not a first segment it knows), so typed directly it is the ordinary 404.
 */
/** The page is always not found by design, so there is no instant navigation to validate (as the side home). */
export const instant = false

export default function Unavailable() {
  notFound()
}
