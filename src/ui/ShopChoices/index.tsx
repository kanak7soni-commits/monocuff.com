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
}

const Context = createContext<ShopChoices>({ low: STARTING_LOW_STOCK, notify: true, guests: true })

/** Given by ShopFrame, from the store's settings, so the size buttons, the size guide, the wishlist and the sign-in drawer follow them. */
export function ShopChoicesProvider({ choices, children }: { choices: ShopChoices; children: ReactNode }) {
  return <Context.Provider value={choices}>{children}</Context.Provider>
}

export function useShopChoices(): ShopChoices {
  return useContext(Context)
}
