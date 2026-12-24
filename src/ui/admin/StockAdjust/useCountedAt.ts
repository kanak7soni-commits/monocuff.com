'use client'

import { useState } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import type { AdminFormAction } from '@/ui/admin/AdminForm'

/** The stock of a size and its pieces sold and not yet packed, as the page shows them. */
export interface Shelf {
  stock: number
  toPack: number
}

/**
 * What each size's quantity was typed against (`expected` and `toPack` of a stock form), by which a count is judged
 * (src/server/admin/stock.ts). The page can be read again while a count stands in its field, as another size of the list is
 * saved or the page is come back to: a colleague may have received pieces meanwhile, which the count does not include.
 * It is sent with the figures it was typed against, is refused, and is told the stock now; from then on the page's own count.
 */
export function useCountedAt() {
  const [typed, setTyped] = useState<Readonly<Record<number, Shelf>>>({})
  return {
    /** The figures to send with a size, given those of the page. */
    at: (variantId: number, now: Shelf): Shelf => typed[variantId] ?? now,
    /** A size's quantity has been typed. */
    type: (variantId: number, { stock, toPack }: Shelf) => setTyped((all) => ({ ...all, [variantId]: { stock, toPack } })),
    /** The form's action. `sizeOf` gives the size a problem's field is about. */
    judged:
      <Result extends AdminResult<object>>(action: AdminFormAction<Result>, sizeOf: (field: string) => number | null): AdminFormAction<Result> =>
      async (previous, form) => {
        const result = await action(previous, form)
        const told = result.ok ? null : new Set(Object.keys(result.fieldErrors ?? {}).map(sizeOf))
        setTyped((all) => (told ? Object.fromEntries(Object.entries(all).filter(([variantId]) => !told.has(Number(variantId)))) : {}))
        return result
      },
  }
}
