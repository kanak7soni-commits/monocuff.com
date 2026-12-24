'use client'

import { unstable_isUnrecognizedActionError, unstable_rethrow } from 'next/navigation'
import { useRef } from 'react'
import { NO_ANSWER, OLD_PAGE, type AdminResult } from '@/lib/admin-result'
import { FORM_KEY, isShown, newFormKey } from '@/lib/form-key'
import { pageRead } from '@/ui/admin/PageRead'

/** What was filled in, apart from what the page showed. */
const filledIn = (form: FormData) =>
  JSON.stringify([...form].filter(([name]) => !isShown(name)).map(([name, value]) => [name, typeof value === 'string' ? value : [value.name, value.size, value.lastModified]]))

/** The action has been done and opens another page (`redirect`): the router is on its way there, and no answer comes. */
function opensPage(error: unknown): boolean {
  try {
    unstable_rethrow(error)
    return false
  } catch {
    return true
  }
}

/**
 * Sends a form of the office to its Server Action with a key of its own, so that it is saved once and gets the
 * same answer however often it arrives (src/server/once.ts). The key stays the same until the form has been saved:
 * when the connection is lost, the change may have been made and only the answer lost, and pressing again then
 * brings that answer. It is another form, with another key, once
 *
 *   - it is about something else: `about` says what (Show in place of Hide; for a button or a dialog opened anew
 *     also when its page was read, `pageRead`, because a page read since shows what has become of the first);
 *   - it holds something else, on a page read again since.
 *
 * A lost connection is answered here in place of the server, and so is a page opened before a deployment that took
 * the action away.
 */
export function useSendOnce<Result extends AdminResult<object>>(
  action: (previous: Result | null, form: FormData) => Promise<Result>,
  about: (form: FormData) => string = () => '',
): (previous: Result | null, form: FormData) => Promise<Result> {
  const sent = useRef<{ key: string; about: string; filledIn: string; read: number } | null>(null)
  return async (previous, form) => {
    const now = { about: about(form), filledIn: filledIn(form), read: pageRead() }
    const first = sent.current
    if (first?.about !== now.about || (first.filledIn !== now.filledIn && first.read !== now.read)) sent.current = { key: newFormKey(), ...now }
    form.set(FORM_KEY, sent.current!.key)
    try {
      const result = await action(previous, form)
      if (result.ok) sent.current = null
      return result
    } catch (error) {
      if (opensPage(error)) {
        sent.current = null
        return { ok: true } as Result
      }
      return (unstable_isUnrecognizedActionError(error) ? OLD_PAGE : { ok: false, message: NO_ANSWER }) as Result
    }
  }
}
