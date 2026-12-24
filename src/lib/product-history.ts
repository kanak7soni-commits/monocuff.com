import type { products, ProductDetails } from '@/server/db/schema'
import { inSentence } from '@/ui/ShopTheLook/words'
import { discountDates } from './admin-discounts'
import { countLabel } from './admin-format'
import type { ProductReturns } from './admin-products'
import { formatINR } from './money'

/*
 * A product's History in words: what each entry changed, with every field named as the details form
 * names it, never by its key (tests/unit/product-history.test.ts holds every key to that).
 */

type SavedColumn = 'name' | 'fabricLine' | 'side' | 'categoryId' | 'fabricId' | 'summary' | 'searchWords' | 'sizeSystem' | 'hsn' | 'gstRule' | 'label' | 'isNew'
export type ProductField = Extract<keyof typeof products.$inferSelect, SavedColumn> | keyof ProductDetails

/** One line about what an entry changed: "₹68,500 to ₹59,000", "Summary and description". */
export function productHistoryDetail(entry: { action: string; detail: Record<string, unknown>; createdAt?: Date }): string | undefined {
  const d = entry.detail
  switch (entry.action) {
    case 'product.price_changed':
    case 'product.sale_ended': {
      const change = sentence([`${priceInHistory(d.from as RecordedChange)} to ${priceInHistory(d.to as RecordedChange)}`])
      return d.endsAt ? `${change}. ${datesOf(d, entry.createdAt)}` : change
    }
    case 'product.sale_scheduled':
      return `${formatINR(Number(d.salePrice))}. ${datesOf(d, entry.createdAt)}`
    case 'product.created':
      return [d.price ? formatINR(Number(d.price)) : '', d.colour ? `in ${String(d.colour)}, sizes ${((d.sizes as string[] | undefined) ?? []).join(', ')}` : ''].filter(Boolean).join(', ') || undefined
    case 'product.duplicated':
      return `Copied from ${inSentence((d.from as { name: string }).name)}`
    case 'product.updated': {
      const changed = [...((d.changed as string[] | undefined) ?? [])].sort((a, b) => FIELD_ORDER.indexOf(a) - FIELD_ORDER.indexOf(b))
      const slug = d.slug as { from: string; to: string } | undefined
      const { was = {}, now = {} } = d as { was?: SavedTogether; now?: SavedTogether }
      const fields = [...new Set(changed.map((key) => savedTogether(key, was, now) ?? fieldWords(key)))]
      if (slug) fields.push(`web address from ${slug.from}`)
      return fields.length ? sentence(fields) : 'No changes'
    }
    case 'product.added_to_collection':
      return String(d.collection ?? '') || undefined
    case 'product.published':
      return d.notified ? `${countLabel(Number(d.notified), 'message')} queued` : undefined
    case 'product.image_added':
      return `As ${roleWords(d.role)}`
    case 'product.image_changed': {
      const role = d.role as { to: string } | undefined
      const place = d.place as { from: number; to: number } | undefined
      const parts = [d.alt ? 'description' : '', d.caption ? 'caption' : '', d.colourId ? 'colour' : '', d.position ? 'position in the frame' : '', role ? `now ${roleWords(role.to)}` : '', place ? `moved from position ${place.from} to ${place.to}` : '']
      return sentence(parts.filter(Boolean)) || undefined
    }
    case 'product.images_reordered': {
      const moved = d.moved as { from: number; to: number } | undefined
      return moved ? `Moved from position ${moved.from} to ${moved.to}` : undefined
    }
    case 'product.part_shown':
    case 'product.part_hidden':
    case 'product.part_deleted':
      return [String(d.part ?? ''), d.notified ? `${countLabel(Number(d.notified), 'message')} queued` : ''].filter(Boolean).join(', ') || undefined
    case 'product.colour_added':
      return String(d.colour ?? '')
    case 'product.colour_changed': {
      const from = d.from as { name: string; hex?: string; family?: string | null }
      const to = d.to as { name: string; hex?: string; family?: string | null }
      const parts = [from.name === to.name ? to.name : `${from.name} to ${to.name}`]
      if (from.hex !== to.hex) parts.push('swatch colour')
      if ((from.family ?? null) !== (to.family ?? null)) parts.push(to.family ? `listed under ${to.family} in the colour filter` : 'listed under its own name in the colour filter')
      return parts.join(', ')
    }
    case 'variant.created':
      return `Size ${String(d.size ?? '')}`
    case 'variant.updated': {
      const size = d.size as { from: string; to: string } | undefined
      const sku = d.sku as { from: string; to: string } | undefined
      if (size) return `Size ${size.from} renamed to ${size.to}`
      if (sku) return `SKU ${sku.from} to ${sku.to}`
      return undefined
    }
    case 'product.colours_reordered':
    case 'product.sizes_reordered':
      return ((d.order as string[] | undefined) ?? []).join(', ')
    default:
      return undefined
  }
}

/** What one change to several products kept of each: the value it held, and the one it was given (src/server/admin/bulk.ts). */
interface SavedTogether {
  isNew?: boolean
  label?: string | null
  returns?: ProductReturns
}

const RETURNS_WORDS: Record<ProductReturns, string> = { policy: 'the standard policy', exchange: 'exchange only', none: 'not returnable' }

/** What became of a field, where the entry says: "badge “New season” removed". Null for a field named alone. */
function savedTogether(key: string, was: SavedTogether, now: SavedTogether): string | null {
  if (key === 'isNew' && now.isNew !== undefined) return now.isNew ? 'added to New in' : 'removed from New in'
  if (key === 'label' && was.label !== undefined) return !now.label ? `badge “${was.label}” removed` : was.label ? `badge “${was.label}” changed to “${now.label}”` : `badge “${now.label}” added`
  if ((key === 'noReturns' || key === 'exchangeOnly') && was.returns && now.returns) return `returns changed from ${RETURNS_WORDS[was.returns]} to ${RETURNS_WORDS[now.returns]}`
  return null
}

/** When a sale starts and ends, as an entry keeps it. */
function datesOf(detail: Record<string, unknown>, now = new Date()): string {
  const at = (key: string) => (detail[key] ? new Date(String(detail[key])) : null)
  return discountDates({ startsAt: at('startsAt'), endsAt: at('endsAt') }, now)
}

/** Every field the details form saves (and the ones only the starting catalogue sets), as History names it and in its order there. */
export const FIELD_WORDS: Record<ProductField, string> = {
  name: 'name',
  fabricLine: 'fabric line',
  side: 'side',
  categoryId: 'category',
  fabricId: 'fabric',
  isNew: 'New in',
  label: 'badge',
  summary: 'summary',
  searchWords: 'search words',
  description: 'description',
  features: 'features',
  composition: 'composition',
  lining: 'lining',
  outer: 'fabric details',
  care: 'care',
  careNote: 'care note',
  making: 'how it is made',
  sizeSystem: 'size system',
  fit: 'fit',
  guideNote: 'size guide note',
  model: 'model details',
  measurements: 'measurements',
  countryOfOrigin: 'country of origin',
  manufactureMonth: 'month of manufacture',
  importMonth: 'month of import',
  styleCode: 'style code',
  hsn: 'HSN',
  piecesInPack: 'pieces in a pack',
  genericName: 'product type',
  gstRule: 'GST',
  maker: 'manufacturer or packer',
  noReturns: 'whether it can be returned',
  exchangeOnly: 'whether it can only be exchanged',
  facts: 'more details',
  sharing: 'search engines and shared links',
  completeTheLook: 'Complete the look',
  alsoLike: 'You may also like',
}

/** The order an entry names its fields in, however the change was stored. One the shop no longer has comes first. */
const FIELD_ORDER = Object.keys(FIELD_WORDS)

/** A field an older entry names and the shop no longer has reads "details" rather than its key. */
function fieldWords(key: string): string {
  return (FIELD_WORDS as Record<string, string>)[key] ?? 'details'
}

function roleWords(role: unknown): string {
  return role === 'main' ? 'the main photograph' : role === 'alternate' ? 'the second view' : role === 'flat' ? 'the technical drawing' : role === 'detail' ? 'a close-up' : 'a gallery photograph'
}

function sentence(words: string[]): string {
  const text = words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** One side of a price change in the audit log. Entries from before the shop kept a record of its prices have no `priorPrice`. */
export interface RecordedChange {
  price?: number
  salePrice?: number | null
  priorPrice?: number | null
}

/** A price in a product's history: "₹899, was ₹1,049", "₹899 (sale price, MRP ₹1,049)", "₹1,049"; "no price" before a draft had one. */
export function priceInHistory({ price = 0, salePrice, priorPrice }: RecordedChange = {}): string {
  if (!price) return 'no price'
  if (salePrice == null) return formatINR(price)
  return priorPrice != null ? `${formatINR(salePrice)}, was ${formatINR(priorPrice)}` : `${formatINR(salePrice)} (sale price, MRP ${formatINR(price)})`
}
