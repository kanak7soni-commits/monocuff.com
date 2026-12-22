import type { ConfirmField } from '@/ui/admin/ConfirmDialog'

/**
 * "Also remove the badge", asked with Remove from New in (Catalogue, Products and Site, Collections,
 * New in): a badge such as "New season" says what New in said. Ticked to start with, and asked only
 * when a product to be removed has a badge.
 */
export function badgeTick(products: readonly { isNew: boolean; badge: string | null }[]): ConfirmField[] {
  const badges = [...new Set(products.flatMap((product) => (product.isNew && product.badge ? [`“${product.badge}”`] : [])))]
  if (!badges.length) return []
  return [{ name: 'removeBadge', label: badges.length === 1 ? `Also remove the badge ${badges[0]}` : 'Also remove their badges', hint: badges.length === 1 ? undefined : badges.join(', '), kind: 'checkbox', defaultValue: 'on' }]
}
