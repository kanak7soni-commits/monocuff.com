import 'server-only'

import { createHash } from 'node:crypto'
import { asc, eq, inArray, sql } from 'drizzle-orm'
import { asSeen, officePrices, variantTitle } from '@/lib/admin-products'
import type { ProductOutcome } from '@/lib/admin-result'
import { formatINR } from '@/lib/money'
import { changedSinceDownload, pricesAsked, readSheet, type OfficePrices, type SheetLine, type SheetProblem, type SheetRow } from '@/lib/product-sheet'
import { statusChip } from '@/ui/admin/StatusChip'
import { inSentence } from '@/ui/ShopTheLook/words'
import { db } from '../db/client'
import { categories, fabrics, productColours, products, variants } from '../db/schema'
import { settleSales } from '../sale-dates'
import { moveStock } from '../stock-movements'
import { recordAction } from './audit'
import { listWhere, updateProductPrice, type ProductListFilter, type Staff } from './products'
import { notifyBackInStock, officeLowStock, piecesToPack } from './stock'

/*
 * Products as a spreadsheet: every size of the products listed, for the file downloaded
 * (/admin/products/spreadsheet/file), and what an uploaded file would change, worked out against the
 * shop as it is now. The same plan is shown before anything is changed and made afterwards: the
 * upload carries the key of the plan staff saw, and a plan that has changed since is shown again
 * instead of made. Prices go through updateProductPrice and stock through the ledger, as when they
 * are typed in the office.
 */

/** Every size of the products a filter of the list finds, in the shop's order. */
export async function productSheet(filter: ProductListFilter): Promise<SheetRow[]> {
  await settleSales()
  const rows = await db
    .select({
      product: products.name,
      status: products.status,
      price: products.price,
      compareAtPrice: products.compareAtPrice,
      hsn: products.hsn,
      category: categories.name,
      fabric: fabrics.name,
      colour: productColours.name,
      size: variants.size,
      sku: variants.sku,
      stock: variants.stock,
      variantId: variants.id,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(fabrics, eq(fabrics.id, products.fabricId))
    .where(listWhere(filter, await officeLowStock()))
    .orderBy(asc(categories.sort), asc(products.sort), asc(products.id), asc(productColours.sort), asc(variants.sort), asc(variants.id))
  const sold = await piecesToPack(db, rows.map((row) => row.variantId))
  return rows.map(({ price, compareAtPrice, status, variantId, ...row }) => {
    const prices = officePrices({ price, compareAtPrice })
    return { ...row, price: prices.price || null, salePrice: prices.salePrice, toPack: sold.get(variantId)?.quantity ?? 0, status: statusChip('product', status).label }
  })
}

export interface PriceChange {
  slug: string
  name: string
  from: OfficePrices
  to: OfficePrices
}

export interface StockChange {
  variantId: number
  slug: string
  /** "The Oxford Shirt in Sky, size M" */
  title: string
  sku: string
  from: number
  to: number
  /** Sold and not yet packed, so not part of either. */
  toPack: number
}

export interface SheetPlan {
  prices: PriceChange[]
  stock: StockChange[]
  /** The rows to check, in the file's order: what each says that cannot be used. The rest can be. */
  problems: SheetProblem[]
  /** Names this plan: the same file against the same shop gives the same key. */
  key: string
}

export type SheetPlanned = ({ ok: true } & SheetPlan) | { ok: false; message: string }

/** What a file would change in the shop as it is now. Changes nothing. */
export async function planSheet(text: string): Promise<SheetPlanned> {
  const read = readSheet(text)
  if (!read.ok) return read
  await settleSales()
  const skus = read.lines.map((line) => line.sku)
  const rows = skus.length
    ? await db
        .select({
          variantId: variants.id,
          sku: variants.sku,
          size: variants.size,
          stock: variants.stock,
          colour: productColours.name,
          colours: sql<number>`(select count(*) from ${productColours} c where c.product_id = ${products.id})::int`,
          slug: products.slug,
          name: products.name,
          price: products.price,
          compareAtPrice: products.compareAtPrice,
          nextSalePrice: products.nextSalePrice,
        })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .innerJoin(productColours, eq(productColours.id, variants.colourId))
        .where(inArray(variants.sku, skus))
    : []
  const bySku = new Map(rows.map((row) => [row.sku, row]))
  const problems = [...read.problems]
  const stock: Omit<StockChange, 'toPack'>[] = []
  const byProduct = new Map<string, { row: (typeof rows)[number]; lines: SheetLine[] }>()
  for (const line of read.lines) {
    const row = bySku.get(line.sku)
    if (!row) {
      problems.push({ row: line.row, message: `No product has the SKU ${line.sku}.` })
      continue
    }
    if (line.stock !== undefined && line.stock !== row.stock) {
      // Sold, received or counted since the file was downloaded: the stock typed was worked out from another one.
      if (line.was.stock !== undefined && line.was.stock !== row.stock) problems.push({ row: line.row, message: changedSinceDownload('Stock', line.was.stock.toLocaleString('en-IN'), row.stock.toLocaleString('en-IN')) })
      else stock.push({ variantId: row.variantId, slug: row.slug, title: variantTitle(row.name, row.size, row.colours > 1 ? row.colour : null), sku: row.sku, from: row.stock, to: line.stock })
    }
    const group = byProduct.get(row.slug) ?? { row, lines: [] }
    group.lines.push(line)
    byProduct.set(row.slug, group)
  }
  const prices: PriceChange[] = []
  for (const { row, lines } of byProduct.values()) {
    const from = officePrices(row)
    const asked = pricesAsked(lines, from)
    if (!asked.ok) {
      problems.push(...asked.problems)
      continue
    }
    const to = asked.prices
    if (to.price === from.price && to.salePrice === from.salePrice) continue
    if (row.nextSalePrice !== null && row.nextSalePrice >= to.price) {
      problems.push({ row: lines[0]!.row, message: `A sale of ${inSentence(row.name)} at ${formatINR(row.nextSalePrice)} is set to start. Enter a higher price, or cancel that sale first.` })
      continue
    }
    prices.push({ slug: row.slug, name: row.name, from, to })
  }
  problems.sort((a, b) => a.row - b.row)
  const key = createHash('sha256').update(JSON.stringify([prices, stock, problems])).digest('hex')
  const sold = await piecesToPack(db, stock.map((change) => change.variantId))
  return { ok: true, prices, stock: stock.map((change) => ({ ...change, toPack: sold.get(change.variantId)?.quantity ?? 0 })), problems, key }
}

/** Makes the changes of a plan: each product's price on its own, then every size's stock together. Answers with what was refused after all. */
export async function applySheet(staff: Staff, plan: SheetPlan): Promise<ProductOutcome[]> {
  const refused: ProductOutcome[] = []
  for (const { slug, name, from, to } of plan.prices) {
    const result = await updateProductPrice(staff, slug, to, asSeen(from.price, from.salePrice))
    if (result.ok) continue
    const message = result.conflict ? 'Its price changed while the file was being saved. Please check it.' : (Object.values(result.fieldErrors ?? {})[0] ?? result.message)
    refused.push({ slug, name, ok: false, message })
  }
  if (!plan.stock.length) return refused
  await db.transaction(async (tx) => {
    const locked = await tx
      .select({ id: variants.id, stock: variants.stock })
      .from(variants)
      .where(inArray(variants.id, plan.stock.map((change) => change.variantId)))
      .orderBy(asc(variants.id))
      .for('update')
    const now = new Map(locked.map((row) => [row.id, row.stock]))
    const changed: number[] = []
    for (const { variantId, slug, title, from, to } of plan.stock) {
      if (now.get(variantId) !== from) {
        refused.push({ slug, name: title, ok: false, message: `Its stock changed while the file was being saved${now.has(variantId) ? ` and is now ${now.get(variantId)}` : ''}. Please check it in Stock.` })
        continue
      }
      const moved = await moveStock(tx, { variantId, delta: to - from, reason: 'correction', staffId: staff.id, note: 'From a spreadsheet.' })
      if (!moved.ok) throw new Error(`the stock of size ${variantId} changed while it was locked`)
      await recordAction(tx, staff, 'stock.adjusted', 'variant', variantId, { reason: 'correction', delta: to - from, from, to, note: 'From a spreadsheet.' })
      changed.push(variantId)
    }
    await notifyBackInStock(tx, changed)
  })
  return refused
}
