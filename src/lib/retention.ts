/**
 * How long personal data is kept once it is no longer needed. The privacy policy says the years in words
 * made from these (src/content/legal.ts, Data retention), and the scheduled job deletes what is older
 * (src/server/old-data.ts). Pure.
 */

import { countLabel } from './admin-format'

export const KEPT_YEARS = {
  /** After the return is completed. */
  returns: 3,
  /** After the answer. */
  complaints: 3,
  /** After it was written. */
  messages: 2,
  /** Staff sign-ins and downloads in History: at least one, as the Digital Personal Data Protection Rules, 2025 ask. */
  accessLog: 1,
  /** After the request, for a size that has not come back in stock. */
  notifyRequests: 1,
} as const

export const KEPT_DAYS = {
  /** After the code has expired. */
  signInCodes: 1,
  /** After the customer was notified. */
  notifyRequests: 90,
} as const

/** "3 years", "1 year". */
export const keptFor = (what: keyof typeof KEPT_YEARS): string => countLabel(KEPT_YEARS[what], 'year')
/** "90 days", "1 day". */
export const keptForDays = (what: keyof typeof KEPT_DAYS): string => countLabel(KEPT_DAYS[what], 'day')
