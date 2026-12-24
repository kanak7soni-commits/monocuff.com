'use client'

import type { CartView } from '@/server/cart'
import { lineDetail } from '@/ui/OrderSummary'
import { pieceList } from '@/ui/ShopTheLook/words'
import { toast } from '@/ui/Toast'
import { useBag } from './index'

/**
 * Shows that an item is in the bag: the bag opens, with "Added to your bag", for a customer who has waited for it. One
 * who has gone on in the meantime, to type a PIN code for example, is told in a message with View bag: the open bag would
 * take the keyboard away, and what is typed with it. `variants`: what was added, by its colour and size; `there`:
 * `sentFrom()`, asked as it was sent (src/ui/still-there.ts).
 */
export function useAdded(): (cart: CartView, variants: readonly number[], there: () => boolean) => void {
  const { openBag } = useBag()
  return (cart, variants, there) => {
    if (there()) return openBag(cart, { added: true })
    const added = cart.lines.filter((line) => variants.includes(line.variantId))
    const [first] = added
    toast({
      message: 'Added to your bag',
      detail: added.length === 1 ? `${first!.name}, ${lineDetail(first!)}` : pieceList(added.map((line) => line.name)),
      image: first && { src: first.image.src },
      action: { label: 'View bag', href: '/bag' },
    })
  }
}
