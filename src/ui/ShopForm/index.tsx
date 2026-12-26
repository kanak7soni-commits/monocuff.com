'use client'

import { useId, type ComponentPropsWithRef, type KeyboardEvent } from 'react'
import { useTypedEarly } from './useTypedEarly'

export interface ShopFormProps extends ComponentPropsWithRef<'form'> {
  /** Enter in a field does not send the form: only its button does. */
  onlyByButton?: boolean
  /** The name under which what the form holds goes along when an update of the website loads the page again (src/ui/after-update.ts). Its fields are found again by their ids. */
  carriedAs?: string
}

/** Not in a part drawn elsewhere on the page whose events React passes up through this form (the sign-in drawer): it has a form of its own. */
function keepEnter(event: KeyboardEvent<HTMLFormElement>) {
  const { target, currentTarget } = event
  if (event.key === 'Enter' && target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'radio' && currentTarget.contains(target)) event.preventDefault()
}

/**
 * The `<form>` of every form of the shop that React answers (`onSubmit`). On a slow phone its fields can be filled in, and
 * its button pressed, before the page is ready: nothing typed is lost, and the press is answered as soon as it can be.
 * tests/unit/shop-forms.test.ts holds every form of the shop to this; the office's have `OfficeForm`.
 */
export function ShopForm({ id, onlyByButton, carriedAs, onKeyDown, ...form }: ShopFormProps) {
  const own = useId()
  const waits = useTypedEarly(id ?? own, carriedAs)
  return <form {...form} id={id ?? own} onKeyDown={onlyByButton ? keepEnter : onKeyDown} data-waits={waits ? (onlyByButton ? 'button' : true) : undefined} />
}
