'use client'

import { useCallback, useLayoutEffect, useRef } from 'react'
import { refusalSummary, type AdminFailure } from '@/lib/admin-result'
import { toast } from '@/ui/Toast'

/** The page a step was made on: its heading ("Order SF-0421") and its address. */
interface MadeOn {
  page: string
  address: string
}

const address = () => window.location.pathname + window.location.search

/** The page on the screen: the ones left before it are in the document too, hidden. */
const thisPage = (): MadeOn => ({
  page: [...document.querySelectorAll('main h1')].find((heading) => heading.getClientRects().length > 0)?.textContent ?? '',
  address: address(),
})

/**
 * A step goes on when its dialog is closed, or its page left, before the answer. One that is refused is then told in a
 * message ("Order SF-0421: Arjun Shah put this order on hold at 3:40 pm."), as the form that would show it is out of
 * sight. Ask for `madeOn()` as the step is sent, and give it to `tell` with the refusal; it returns whether it had to
 * tell. `shown` is whether the dialog is open.
 */
export function useLateRefusal(shown = true): { madeOn: () => MadeOn; tell: (refusal: AdminFailure, from: MadeOn) => boolean } {
  const inSight = useRef(shown)
  useLayoutEffect(() => {
    inSight.current = shown
    return () => {
      inSight.current = false
    }
  }, [shown])
  const tell = useCallback((refusal: AdminFailure, from: MadeOn) => {
    if (inSight.current) return false
    const words = refusalSummary(refusal, []) ?? refusal.message
    const left = from.address !== address()
    toast({ message: left && from.page ? `${from.page}: ${words}` : words, tone: 'info', action: left ? { label: 'Open the page', href: from.address } : undefined })
    return true
  }, [])
  return { madeOn: thisPage, tell }
}
