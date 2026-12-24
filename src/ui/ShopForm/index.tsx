'use client'

import { useId, type ComponentPropsWithRef } from 'react'
import { useTypedEarly } from './useTypedEarly'

/**
 * The `<form>` of every form of the shop that React answers (`onSubmit`). On a slow phone its fields can be filled in, and
 * its button pressed, before the page is ready: nothing typed is lost, and the press is answered as soon as it can be.
 * tests/unit/shop-forms.test.ts holds every form of the shop to this; the office's have `OfficeForm`.
 */
export function ShopForm({ id, ...form }: ComponentPropsWithRef<'form'>) {
  const own = useId()
  const waits = useTypedEarly(id ?? own)
  return <form {...form} id={id ?? own} data-waits={waits || undefined} />
}
