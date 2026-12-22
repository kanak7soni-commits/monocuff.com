import { countLabel } from '@/lib/admin-format'
import { formatINR } from '@/lib/money'
import type { AuditEntry } from '@/server/admin/audit'
import type { products, ProductDetails } from '@/server/db/schema'
import { priceInHistory, type RecordedChange } from './price-words'

/*
 * A product's History in words: what each entry changed, with every field named as the details form
 * names it, never by its key (tests/unit/product-history.test.ts holds every key to that).
 */

type SavedColumn = 'name' | 'fabricLine' | 'side' | 'categoryId' | 'fabricId' | 'summary' | 'searchWords' | 'sizeSystem' | 'hsn' | 'gstRule' | 'label' | 'isNew'
export type ProductField = Extract<keyof typeof products.$inferSelect, SavedColumn> | keyof ProductDetails

/** One line about what an entry changed: "₹68,500 to ₹59,000", "Summary and description". */
export function historyDetail(entry: Pick<AuditEntry, 'action' | 'detail'>): string | undefined {
  const d = entry.detail as Record<string, unknown>
  switch (entry.action) {
    case 'product.price_changed': {
      return sentence([`${priceInHistory(d.from as RecordedChange)} to ${priceInHistory(d.to as RecordedChange)}`])
    }
    case 'product.created':
      return [d.price ? formatINR(Number(d.price)) : '', d.colour ? `in ${String(d.colour)}, sizes ${((d.sizes as string[] | undefined) ?? []).join(', ')}` : ''].filter(Boolean).join(', ') || undefined
    case 'product.duplicated':
      return `Copied from ${(d.from as { name: string }).name}`
    case 'product.updated': {
      const changed = (d.changed as string[] | undefined) ?? []
      const slug = d.slug as { from: string; to: string } | undefined
      const fields = changed.map(fieldWords)
      if (slug) fields.push(`web address from ${slug.from}`)
      return fields.length ? sentence(fields) : 'No changes'
    }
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

/** Every field the details form saves (and the ones only the starting catalogue sets), as History names it. */
export const FIELD_WORDS: Record<ProductField, string> = {
  name: 'name',
  fabricLine: 'fabric line',
  side: 'side',
  categoryId: 'category',
  fabricId: 'fabric',
  summary: 'summary',
  searchWords: 'search words',
  sizeSystem: 'size system',
  hsn: 'HSN',
  genericName: 'product type',
  gstRule: 'GST',
  label: 'badge',
  isNew: 'New in',
  description: 'description',
  features: 'features',
  composition: 'composition',
  outer: 'fabric details',
  lining: 'lining',
  care: 'care',
  careNote: 'care note',
  countryOfOrigin: 'country of origin',
  manufactureMonth: 'month of manufacture',
  importMonth: 'month of import',
  styleCode: 'style code',
  fit: 'fit',
  guideNote: 'size guide note',
  model: 'model details',
  measurements: 'measurements',
  completeTheLook: 'Complete the look',
  alsoLike: 'You may also like',
  maker: 'manufacturer or packer',
  piecesInPack: 'pieces in a pack',
  facts: 'more details',
  noReturns: 'whether it can be returned',
  sharing: 'search engines and shared links',
  making: 'how it is made',
}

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
