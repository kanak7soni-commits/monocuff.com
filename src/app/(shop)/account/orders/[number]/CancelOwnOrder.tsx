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
        return result.ok ? null : result.message
      }}
      onCancelled={() => document.getElementById('h-status')?.focus()}
    />
  )
}
