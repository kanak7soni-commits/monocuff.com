import 'server-only'

import { lowStockOf } from '@/lib/product-display'
import type { ShopChoices } from '@/ui/ShopChoices'
import { reaches } from './senders'
import { getSettings } from './site'

/** What <ShopChoicesProvider> gives the pages: the owner's choices (Settings, Policies) and where a sign-in code can be sent. */
export async function getShopChoices(): Promise<ShopChoices> {
  const { policies } = await getSettings()
  return {
    low: lowStockOf(policies),
    notify: policies.notifyOn,
    guests: policies.guestOn,
    codes: { sms: reaches('sms'), email: reaches('email') },
  }
}
