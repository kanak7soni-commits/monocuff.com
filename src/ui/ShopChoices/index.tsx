'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { STARTING_LOW_STOCK, type LowStock } from '@/lib/product-display'

/** Choices of the store (Settings, Policies) that parts of many pages follow. */
export interface ShopChoices {
  /** When customers read that stock is low. */
  low: LowStock
  /** Notify me is offered on sold-out sizes. */
  notify: boolean
  /** Customers can order without signing in. */
  guests: boolean
  /** "14% off" stands beside the prices of items in Sale. */
  percentOff: boolean
  /** The channels customers are written to, sign-in codes included: both while the shop is tried out, and only email while no SMS is sent (src/server/senders). */
  sends: { sms: boolean; email: boolean }
}

const Context = createContext<ShopChoices>({ low: STARTING_LOW_STOCK, notify: true, guests: true, percentOff: false, sends: { sms: true, email: true } })

/** Given by ShopFrame and the checkout's layout (src/server/shop-choices.ts), so the size buttons, the size guide, the wishlist, the sign-in drawer and every price follow them. */
export function ShopChoicesProvider({ choices, children }: { choices: ShopChoices; children: ReactNode }) {
  return <Context.Provider value={choices}>{children}</Context.Provider>
}

export function useShopChoices(): ShopChoices {
  return useContext(Context)
}
