'use client'

import { useRef } from 'react'
import { NO_ANSWER, type AdminResult } from '@/lib/admin-result'
import { FORM_KEY, newFormKey } from '@/lib/form-key'

/**
 * Sends a form of the office to its Server Action with a key of its own, so that a step which adds
 * something (a refund, stock received, a note, a message) is done once however often the form arrives
 * (src/server/once.ts). The key stays the same until the form has been saved: when the connection is lost,
 * the change may have been made and only the answer lost, and pressing again then brings that answer. A
 * lost connection is answered here in place of the server.
 */
export function useSendOnce<Result extends AdminResult<object>>(action: (previous: Result | null, form: FormData) => Promise<Result>): (previous: Result | null, form: FormData) => Promise<Result> {
  const key = useRef<string | null>(null)
  return async (previous, form) => {
    key.current ??= newFormKey()
    form.set(FORM_KEY, key.current)
    try {
      const result = await action(previous, form)
      if (result.ok) key.current = null
      return result
    } catch {
      return { ok: false, message: NO_ANSWER } as Result
    }
  }
}
