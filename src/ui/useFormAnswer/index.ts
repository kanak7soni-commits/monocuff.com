'use client'

import { unstable_isUnrecognizedActionError as isUnrecognizedActionError, unstable_rethrow } from 'next/navigation'
import { useActionState, useState, useTransition, type FormEvent } from 'react'
import { ANSWERED_HERE } from '@/lib/form-values'

/**
 * A form that must work by itself, as a plain form post, until its page is interactive: signing in to the office,
 * unsubscribing. From then on it is sent from here, so that what was typed stays after a refusal, and so does the
 * page when no answer comes back: without a connection an action throws, and React would put the error page in the
 * form's place. `lost` is what the form is told then, with `reload` when the page was opened before a deployment
 * that took the action away and only a new one helps.
 *
 *   const { state, posted, pending, form } = useFormAnswer(signInAction, (reload) => ({ ok: false, message: … }))
 *   <form {...form}>
 *
 * `refuse` can answer in the server's place, before anything is sent (a browser that keeps no cookies). An answer
 * with an address to open (`opens`) is not told: that page is loaded afresh in this one's place, and the button shows that
 * it is at work until then.
 *
 * `state` is the last answer, which goes while the form is sent again, so that the same one is read out again;
 * `posted` the answer to a plain form post, with what its fields begin with.
 */
export function useFormAnswer<State extends object>(action: (previous: State | null, form: FormData) => Promise<State>, lost: (reload: boolean) => State, refuse?: () => State | undefined) {
  const [posted, post] = useActionState<State | null, FormData>(action as (previous: Awaited<State> | null, form: FormData) => Promise<State>, null)
  const [told, setTold] = useState<State | null>(posted)
  const [pending, startTransition] = useTransition()

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const sent = new FormData(event.currentTarget)
    sent.set(ANSWERED_HERE, '1')
    const refused = refuse?.()
    startTransition(async () => {
      let answer: State
      try {
        answer = refused ?? (await action(told, sent))
      } catch (error) {
        // Not a failure: the next page is opening.
        unstable_rethrow(error)
        answer = lost(isUnrecognizedActionError(error))
      }
      if ('opens' in answer) {
        window.location.replace(String(answer.opens))
        return new Promise(() => {})
      }
      startTransition(() => setTold(answer))
    })
  }

  return { state: pending ? null : told, posted, pending, form: { action: post, onSubmit } }
}

/** To the field whose answer was refused, with what it holds chosen, to type it again. Choosing it alone would leave the keyboard where it was. */
export function typeAgain(field: HTMLInputElement | null) {
  field?.focus()
  field?.select()
}
