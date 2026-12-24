'use client'

import { useRouter } from 'next/navigation'
import { useMemo } from 'react'
import { useOnScreen } from '@/ui/useWhenHidden'

/**
 * The router, for a step that opens another page once it has been done (the order just placed). Whoever has gone on to a
 * page of their own meanwhile stays there: the message says that it has been done.
 */
export function useRouterHere() {
  const router = useRouter()
  const onScreen = useOnScreen()
  return useMemo(
    () => ({
      push: (address: string) => {
        if (onScreen.current) router.push(address)
      },
      replace: (address: string) => {
        if (onScreen.current) router.replace(address)
      },
    }),
    [router, onScreen],
  )
}
