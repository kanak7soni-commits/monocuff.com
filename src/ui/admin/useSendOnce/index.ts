'use client'

import { unstable_rethrow } from 'next/navigation'
import { useRef } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import { FORM_KEY, isShown, newFormKey } from '@/lib/form-key'
import { noAnswer } from '@/ui/admin/no-answer'
import { pageRead, readAgain } from '@/ui/admin/PageRead'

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
 *   - it is about something else: `about` says what (Show in place of Hide);
 *   - it holds something else, on a page read again since;
 *   - it is a button or a dialog, whose page was read again before it was pressed or opened anew: that page shows what
 *     has become of the first. `opened` says when it was read (`pageRead`).
 *
 * A lost connection is answered here in place of the server, and so is a page opened before a deployment that took
 * the action away.
 */
export function useSendOnce<Result extends AdminResult<object>>(
  action: (previous: Result | null, form: FormData) => Promise<Result>,
  { about = () => '', opened }: { about?: (form: FormData) => string; opened?: () => number } = {},
): (previous: Result | null, form: FormData) => Promise<Result> {
  const sent = useRef<{ key: string; about: string; filledIn: string; read: number } | null>(null)
  return async (previous, form) => {
    const now = { about: about(form), filledIn: filledIn(form), read: (opened ?? pageRead)() }
    let first = sent.current
    if (!first || first.about !== now.about || (readAgain(first.read, now.read) && (opened || first.filledIn !== now.filledIn))) first = { key: newFormKey(), ...now }
    // Pressed before its page had said when it was read: it is this one.
    else first.read ||= now.read
    sent.current = first
    form.set(FORM_KEY, first.key)
    try {
      const result = await action(previous, form)
      if (result.ok) sent.current = null
      return result
    } catch (error) {
      if (opensPage(error)) {
        sent.current = null
        return { ok: true } as Result
      }
      return noAnswer(error) as Result
    }
  }
}
