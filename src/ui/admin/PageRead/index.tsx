'use client'

import { useEffect } from 'react'
import { istDateTimeValue } from '@/lib/site/shop-status'

/*
 * When the page on the screen was read from the server: every page of the office says so in its header. The pages
 * left behind stay in the document, and one that is gone back to shows what it showed then, with its own time.
 */

/** `ahead`: how far the server's clock is ahead of this computer's. A page that took a while only makes it look less, so the most seen is right. */
const page = { read: 0, ahead: -Infinity }

/** Drawn by PageHeader, with the server's time. */
export function PageRead({ at }: { at: number }) {
  useEffect(() => {
    page.read = at
    page.ahead = Math.max(page.ahead, at - Date.now())
  }, [at])
  return null
}

/** The time the page on the screen was read: another one means that it shows what has been done since. */
export const pageRead = (): number => page.read

/** This moment, as a date and a date and time field hold it: what a dialog offers as it is opened, however long the page has been open. */
export function nowInFields(): { date: string; dateTime: string } {
  const dateTime = istDateTimeValue(new Date(Date.now() + (Number.isFinite(page.ahead) ? page.ahead : 0)).toISOString())
  return { date: dateTime.slice(0, 10), dateTime }
}
