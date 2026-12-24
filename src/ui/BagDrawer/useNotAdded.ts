'use client'

import { toast } from '@/ui/Toast'
import { useOnScreen } from '@/ui/useWhenHidden'

/**
 * Says that an item could not be put in the bag: beside its button, through `say`, or in a message for a customer who
 * has gone on to another page before the shop's answer came, and would take the item to be in the bag.
 */
export function useNotAdded(say: (message: string) => void): (item: { title: string; href: string }, why?: string) => void {
  const onScreen = useOnScreen()
  return ({ title, href }, why) => {
    if (onScreen.current) say(why ?? 'We could not add this item to your bag. Please try again.')
    else toast({ message: `${title} could not be added to your bag. ${why ?? 'Please try again.'}`, tone: 'info', action: { label: 'View item', href } })
  }
}
