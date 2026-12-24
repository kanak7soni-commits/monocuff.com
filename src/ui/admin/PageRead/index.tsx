'use client'

import { useEffect } from 'react'
import { istDateTimeValue } from '@/lib/site/shop-status'

/*
 * When the page on the screen was read from the server: every page of the office says so in its header. The pages
 * left behind stay in the document, and one that is gone back to shows what it showed then, with its own time.
 */

/** `ahead`: how far the server's clock is ahead of this computer's. A page that took a while only makes it look less, so the most seen is right. */
const page = { read: 0, ahead: -Infinity }

/** Drawn by PageHeader, with the server's time. The page opened after it says its own a moment after it is shown. */
export function PageRead({ at }: { at: number }) {
  useEffect(() => {
    page.read = at
    page.ahead = Math.max(page.ahead, at - Date.now())
    return () => {
      page.read = 0
    }
  }, [at])
  return null
}

/** The time the page on the screen was read; 0 for one just shown, which has not said it yet. */
export const pageRead = (): number => page.read

/** Whether the page was read again between two moments, so that it shows what has been done since the first. */
export const readAgain = (first: number, now: number): boolean => first !== now && first !== 0 && now !== 0

/** This moment, as a date and a date and time field hold it: what a dialog offers as it is opened, however long the page has been open. */
export function nowInFields(): { date: string; dateTime: string } {
  const dateTime = istDateTimeValue(new Date(Date.now() + (Number.isFinite(page.ahead) ? page.ahead : 0)).toISOString())
  return { date: dateTime.slice(0, 10), dateTime }
}
