'use client'

import { cancelOwnOrderAction } from '@/app/actions/account'
import { CancelOnline } from '@/ui/CancelOnline'

/** "Cancel this order" on an order in the account: the page is read again, and shows it as cancelled. */
export function CancelOwnOrder({ number, money }: { number: string; money: string }) {
  return (
    <CancelOnline
      number={number}
      money={money}
      cancel={async () => {
        const result = await cancelOwnOrderAction(number)
        if (!result.ok) return result.message
        // The button goes with the refresh, so focus moves to what the page now says of the order.
        window.setTimeout(() => document.getElementById('h-status')?.focus(), 400)
        return null
      }}
    />
  )
}
