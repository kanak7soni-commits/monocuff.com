import 'server-only'

import { z } from 'zod'

/**
 * What a page about several products or orders showed of each (`asSeen`, `saleSeen`, `parcelSeen`), by
 * its address or number, as one field of the form: what someone else has changed since is refused, and
 * the others go through.
 */
export const seenOfEach = z
  .string()
  .max(200_000)
  .transform((value, context) => {
    try {
      return JSON.parse(value) as unknown
    } catch {
      context.addIssue({ code: 'custom', message: 'Not what the page sends.' })
      return z.NEVER
    }
  })
  .pipe(z.record(z.string(), z.string()))
