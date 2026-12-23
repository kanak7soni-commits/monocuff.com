import 'server-only'

import { asc, sql } from 'drizzle-orm'
import { addedChart, type BodyCharts } from '@/lib/size-chart'
import { isAddedChart, type AddedChartKey, type SizeSystem } from '@/lib/sizes'
import { SIZE_SYSTEM_PROBLEM } from '@/lib/admin-products'
import type { SizeCharts } from '@/lib/site/size-charts'
import { db, type Tx } from '../db/client'
import { categories, products } from '../db/schema'
import { readStoredDocument } from '../site/stored'

/*
 * The size charts the owner adds (Catalogue, Size guide), where they are chosen: a category's
 * setting for new products and each product, whatever its status. A chart in use cannot be removed,
 * and one that has been removed cannot be chosen.
 */

/** Where one added chart is chosen. */
export interface ChartUse {
  /** The categories whose new products start with it, by name. */
  categories: string[]
  products: { slug: string; name: string }[]
}

/** Where each added chart is chosen, by its key; one chosen nowhere is left out. */
export async function chartUses(tx: Tx | typeof db = db): Promise<Record<AddedChartKey, ChartUse>> {
  const [categoryRows, productRows] = await Promise.all([
    tx.select({ name: categories.name, system: sql<string | null>`${categories.newProduct}->>'sizeSystem'` }).from(categories).orderBy(asc(categories.sort)),
    tx.select({ slug: products.slug, name: products.name, system: products.sizeSystem }).from(products).orderBy(asc(products.sort), asc(products.id)),
  ])
  const uses: Record<AddedChartKey, ChartUse> = {}
  const entryFor = (key: AddedChartKey) => (uses[key] ??= { categories: [], products: [] })
  for (const { name, system } of categoryRows) if (system && isAddedChart(system)) entryFor(system).categories.push(name)
  for (const { slug, name, system } of productRows) if (isAddedChart(system)) entryFor(system).products.push({ slug, name })
  return uses
}

/** "2 products and the category Kurtas", "The Long Kurta" */
export function usedBy({ categories: names, products: list }: ChartUse): string {
  const parts = [
    list.length === 1 ? list[0]!.name : list.length ? `${list.length} products` : null,
    names.length ? `the ${names.length === 1 ? 'category' : 'categories'} ${names.join(', ')}` : null,
  ]
  return parts.filter(Boolean).join(' and ')
}

/** Why the size charts cannot be saved without a chart they had: it is still chosen somewhere. Null when nothing is lost. */
export async function removedChartProblem(tx: Tx, before: unknown, after: SizeCharts): Promise<string | null> {
  const kept = new Set((after.added ?? []).map((chart) => chart.key))
  const lost = ((before as SizeCharts | null)?.added ?? []).filter((chart) => !kept.has(chart.key))
  if (!lost.length) return null
  const uses = await chartUses(tx)
  const used = lost.find((chart) => uses[chart.key])
  return used ? `${used.name} cannot be removed while it is used by ${usedBy(uses[used.key]!)}. Choose another size system there first.` : null
}

/** A size system chosen for a product or a category: the problem when it names a chart that has been removed. */
export async function sizeSystemProblem(system: SizeSystem | undefined): Promise<string | null> {
  if (!system || !isAddedChart(system)) return null
  return addedChart(system, (await readStoredDocument('size-charts')) as BodyCharts) ? null : SIZE_SYSTEM_PROBLEM
}
