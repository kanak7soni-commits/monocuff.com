'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

/**
 * For the editor of something new that has a screen of its own once it is added (a page, a story):
 * call `open` with that screen's address after the save. It opens when the save has settled, so the
 * words kept in the browser for this one (KeptWords) have been forgotten by then. `opening` until it
 * is there: what is typed here meanwhile would be left behind, so make the form `inert` while it is
 * true, as well as while the form is on its way.
 */
export function useOpenAdded(): { opening: boolean; open: (address: string) => void } {
  const router = useRouter()
  const [address, setAddress] = useState<string | null>(null)
  useEffect(() => {
    if (address) router.replace(address)
  }, [address, router])
  return { opening: address !== null, open: setAddress }
}
