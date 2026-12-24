'use client'

import { useCallback, useLayoutEffect, useRef } from 'react'
import { refusalSummary, type AdminFailure } from '@/lib/admin-result'
import { sentFrom } from '@/ui/still-there'
import { toast } from '@/ui/Toast'

/** The page a step was made on: its heading ("Order SF-0421") and its address. */
interface MadeOn {
  page: string
  address: string
  /** Of a form whose answer moves the focus: what it is called ("Price", "Edit Ink"), and whether whoever sent it is still at it (src/ui/still-there.ts). */
  form?: { name: string; there: () => boolean }
}

const address = () => window.location.pathname + window.location.search

/** The page on the screen: the ones left before it are in the document too, hidden. */
const thisPage = (): MadeOn => ({
  page: [...document.querySelectorAll('main h1')].find((heading) => heading.getClientRects().length > 0)?.textContent ?? '',
  address: address(),
})

const nameOf = (form: Element) => form.getAttribute('aria-label') ?? document.getElementById(form.getAttribute('aria-labelledby') ?? '')?.textContent ?? ''

/**
 * A step goes on when its dialog is closed, or its page left, before the answer. One that is refused is then told in a
 * message ("Order SF-0421: Arjun Shah put this order on hold at 3:40 pm."), as the form that would show it is out of
 * sight. Ask for `madeOn()` as the step is sent, and give it to `tell` with the refusal; it returns whether it had to
 * tell. `shown` is whether the dialog is open. With `madeOn(form)`, whoever has gone on to another part of the page is
 * told in a message too ("Price: Enter a price."), in place of the focus moving to the problem; `name` is what the form
 * is called when it has no label of its own.
 */
export function useLateRefusal(shown = true): { madeOn: (form?: Element | null, name?: string) => MadeOn; tell: (refusal: AdminFailure, from: MadeOn) => boolean } {
  const inSight = useRef(shown)
  useLayoutEffect(() => {
    inSight.current = shown
    return () => {
      inSight.current = false
    }
  }, [shown])
  const tell = useCallback((refusal: AdminFailure, from: MadeOn) => {
    if (inSight.current && (!from.form || from.form.there())) return false
    const words = refusalSummary(refusal, []) ?? refusal.message
    const left = from.address !== address()
    const about = left ? from.page : from.form?.name
    toast({ message: about ? `${about}: ${words}` : words, tone: 'info', action: left ? { label: 'Open the page', href: from.address } : undefined })
    return true
  }, [])
  const madeOn = useCallback((form?: Element | null, name?: string): MadeOn => ({ ...thisPage(), ...(form ? { form: { name: name ?? nameOf(form), there: sentFrom(form) } } : {}) }), [])
  return { madeOn, tell }
}
