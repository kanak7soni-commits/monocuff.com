'use client'

import { useCallback, useState, useTransition } from 'react'
import { unlessLeft } from '@/ui/leaving'

/**
 * Sends something to the shop, and says whether it is on its way: from the press until the answer has been drawn,
 * together with the page as it has become.
 *
 *   const [sending, send] = useSending()
 *   if (sending) return
 *   send(async () => {
 *     const answer = await saveAction(form)
 *     startTransition(() => setAnswer(answer))
 *   })
 *
 * Use it in place of `useTransition` with an asynchronous function, which holds every link until the answer has come
 * (src/ui/leaving.ts). Whoever has gone on to another page has the work finished all the same.
 *
 * `waiting`, the third, ends as the answer comes, before the page has been drawn: for a button that is pressed again as
 * soon as the answer shows, and shows it at once (+ and − in the bag).
 */
export function useSending(): [sending: boolean, send: (work: () => Promise<unknown>) => void, waiting: boolean] {
  const [drawing, start] = useTransition()
  // Counted apart: gone on to another page and back again before the answer, it is still on its way.
  const [waiting, setWaiting] = useState(0)
  const send = useCallback(
    (work: () => Promise<unknown>) => {
      setWaiting((n) => n + 1)
      start(() => unlessLeft(work().finally(() => setWaiting((n) => n - 1))))
    },
    [start],
  )
  return [drawing || waiting > 0, send, waiting > 0]
}
