import { inSentence } from '@/ui/ShopTheLook/words'
import { formatINR } from './money'
import type { ShopRules } from './shop-rules'

/** The limits of one order (Settings, Policies): the bag, checkout and the order itself all ask here. */
export type OrderLimits = Pick<ShopRules, 'maxPerItem' | 'maxItems' | 'minOrder'>

/** The most characters of a customer's delivery instructions: what fits a courier's label. */
export const MAX_INSTRUCTIONS = 200

/** The most characters of a customer's comments on an item they return, and what a longer text is refused with. */
export const MAX_RETURN_COMMENT = 300
export const RETURN_COMMENT_LONG = `Please keep your comments to ${MAX_RETURN_COMMENT} characters.`

/** The most addresses an account keeps: those saved in the address book, and new ones that checkout saves. */
export const MAX_ADDRESSES = 10

const items = (count: number) => (count === 1 ? '1 item' : `${count} items`)

/** Refused when a line would go past the most of one item. */
export function perItemLimit(rules: OrderLimits): string {
  return `You can add up to ${rules.maxPerItem} of each item. For larger orders, please contact customer care.`
}

/** Refused when the bag would go past the most items in an order. */
export function itemsLimit(maxItems: number): string {
  return `You can order up to ${items(maxItems)} at a time. For larger orders, please contact customer care.`
}

/**
 * What the bag must change before it can be ordered, or null when it is within the limits: shown in
 * place of the checkout buttons, and what an order past a limit is refused with. A bag filled before
 * a limit was lowered is told here.
 */
export function overLimits(bag: { lines: readonly { title: string; quantity: number }[]; goods: number }, rules: OrderLimits): string | null {
  const over = bag.lines.find((line) => line.quantity > rules.maxPerItem)
  if (over) return `You can order up to ${rules.maxPerItem} of each item. Please reduce the quantity of ${inSentence(over.title)} to continue.`
  const count = bag.lines.reduce((sum, line) => sum + line.quantity, 0)
  if (rules.maxItems !== null && count > rules.maxItems) return `You can order up to ${items(rules.maxItems)} at a time. Please remove ${items(count - rules.maxItems)} to continue.`
  if (bag.goods < rules.minOrder) return `The minimum order value is ${formatINR(rules.minOrder)}. Please add items worth ${formatINR(rules.minOrder - bag.goods)} or more to continue.`
  return null
}
