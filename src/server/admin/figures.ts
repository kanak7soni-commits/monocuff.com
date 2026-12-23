import 'server-only'

import { asc, eq, inArray, min, sql, type SQL } from 'drizzle-orm'
import type { Paise } from '@/lib/money'
import { NO_SALES, addUp, byDate, listedBy, periodWindow, productSales, type CatalogueSize, type DatedTally, type Figures, type ListedBy, type Period, type ProductSales, type SoldLine, type Tally } from '@/lib/sales-figures'
import { store } from '@/theme/store'
import { db } from '../db/client'
import { orders, productColours, products, variants } from '../db/schema'
import { variantOffered } from '../off-shop'
import { testPaidOrders } from './order-export'
import { refundsOffTotal } from './refunds'

/*
 * The shop's sales, for Overview (the last days) and for Shop, Sales figures (any dates, and by
 * product): the one place that decides what is counted, and FIGURES_COUNT (src/lib/sales-figures.ts)
 * says it in words on both. Read-only; the pages check `figures.view`.
 *
 * An order counts on the day in India it was placed (paid, or confirmed for cash on delivery), at its
 * stored totals, never recomputed. Left out: one cancelled since, a replacement sent free of charge, and
 * one paid in the payment provider's test mode, as from a month's GST. A checkout never paid for was
 * never placed. The database adds everything up, so a year of orders is a few rows here.
 *
 * A refund counts on the day it was paid, whenever its order was placed, for what it takes off a sale
 * that is counted (`refundsOffTotal`, ./refunds.ts): for items returned, a fault, a late delivery. What
 * gives back the money of a cancelled order or item, or of a payment made twice, takes nothing off, as
 * that money is not in the sales to begin with (`otherRefunds`). So the sales less the refunds are the
 * money kept, once every refund recorded has been paid.
 */

/** A moment's day or month in India, as a tally's key. The column is one written here, and the zone a fixed setting. */
function keyOf(column: 'o.placed_at' | 'r.processed_at', by: ListedBy): SQL {
  if (!/^[A-Za-z_]+(?:\/[A-Za-z_+-]+)*$/.test(store.timeZone)) throw new Error(`Unexpected time zone "${store.timeZone}"`)
  return sql.raw(`to_char(${column} at time zone '${store.timeZone}', '${by === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM'}')`)
}

/** The orders placed in a period, each with its day or month and whether it is a sale, was cancelled or was paid in test mode. */
function placedOrders(period: Period, by: ListedBy): SQL {
  const { start, end } = periodWindow(period)
  return sql`(
    select o.id, ${keyOf('o.placed_at', by)} as key, o.total, o.tax_total, o.delivery_fee + o.cod_fee as fees,
      case when t.order_id is not null then 'test' when o.status = 'cancelled' then 'cancelled' else 'sale' end as state
    from orders o left join ${testPaidOrders} t on t.order_id = o.id
    where o.placed_at >= ${start.toISOString()} and o.placed_at < ${end.toISOString()} and o.source <> 'replacement'
  )`
}

/** The refunds paid in a period, each with its day or month and what it takes off the sales. */
function paidRefunds(period: Period, by: ListedBy): SQL {
  const { start, end } = periodWindow(period)
  const paidThen = sql`r.processed_at >= ${start.toISOString()} and r.processed_at < ${end.toISOString()}`
  return sql`(
    select ${keyOf('r.processed_at', by)} as key, r.amount, case when o.placed_at is not null and o.status <> 'cancelled' then r.off_total else 0 end as off_sales
    from ${refundsOffTotal(sql`r.order_id in (select r.order_id from refunds r where r.status = 'processed' and ${paidThen})`)} r
      join orders o on o.id = r.order_id left join ${testPaidOrders} t on t.order_id = o.id
    where ${paidThen} and t.order_id is null
  )`
}

export interface SalesByDate {
  by: ListedBy
  total: Figures
  /** Every day or month of the dates, oldest first, those without orders included. */
  rows: DatedTally[]
  /** What was refunded in these dates and takes nothing off the sales: for cancelled orders and items, and payments made twice. */
  otherRefunds: Paise
}

/** Orders, sales and refunds between two days in India, in all and by day, or by month for a longer time. */
export async function salesByDate(period: Period): Promise<SalesByDate> {
  const by = listedBy(period)
  const [placed, items, refunded, [first]] = await Promise.all([
    db.execute(sql`
      select o.key, count(*) filter (where o.state = 'sale') as orders, sum(o.total) filter (where o.state = 'sale') as sales, sum(o.tax_total) filter (where o.state = 'sale') as tax,
        sum(o.fees) filter (where o.state = 'sale') as fees, count(*) filter (where o.state = 'cancelled') as cancelled, count(*) filter (where o.state = 'test') as test
      from ${placedOrders(period, by)} o group by o.key`),
    db.execute(sql`select o.key, sum(l.quantity) as items from ${placedOrders(period, by)} o join order_lines l on l.order_id = o.id where o.state = 'sale' group by o.key`),
    db.execute(sql`select r.key, sum(r.off_sales) as refunds, sum(r.amount - r.off_sales) as others from ${paidRefunds(period, by)} r group by r.key`),
    by === 'month' ? db.select({ placedAt: min(orders.placedAt) }).from(orders) : [],
  ])
  const tallies = new Map<string, Tally>()
  let otherRefunds = 0
  for (const { key, others, ...sums } of [...placed, ...items, ...refunded] as unknown as Record<string, string | null>[]) {
    // Sums come as text, and as null where nothing was added up.
    const read = Object.fromEntries(Object.entries(sums).map(([name, sum]) => [name, Number(sum ?? 0)]))
    tallies.set(key!, { ...(tallies.get(key!) ?? { key: key!, ...NO_SALES }), ...read })
    otherRefunds += Number(others ?? 0)
  }
  const found = [...tallies.values()]
  return { by, total: addUp(found), rows: byDate(period, found, first?.placedAt ?? null), otherRefunds }
}

/** What each product sold between two days in India, most first, by colour and size, with what came back since and the stock now. */
export async function salesByProduct(period: Period): Promise<ProductSales[]> {
  const sold = (await db.execute(sql`
    select l.product_id, l.variant_id, l.product_slug as slug, l.name, l.colour_name as colour, l.size, sum(l.quantity) as quantity, sum(back.quantity) as returned,
      sum(l.unit_price::bigint * l.quantity - l.discount) as amount
    from ${placedOrders(period, 'day')} o join order_lines l on l.order_id = o.id
      left join (
        select rl.order_line_id, sum(coalesce(rl.received_quantity, rl.quantity)) as quantity
        from return_lines rl join returns ret on ret.id = rl.return_id
        where ret.status in ('received', 'refunded', 'exchanged', 'closed') and rl.accepted is distinct from false
        group by rl.order_line_id
      ) back on back.order_line_id = l.id
    where o.state = 'sale'
    group by l.product_id, l.variant_id, l.product_slug, l.name, l.colour_name, l.size
    order by max(l.id) desc`)) as unknown as { product_id: number | null; variant_id: number | null; slug: string; name: string; colour: string; size: string; quantity: string; returned: string | null; amount: string }[]
  const lines = sold.map(({ product_id, variant_id, quantity, returned, amount, ...asSold }): SoldLine => ({ ...asSold, productId: product_id, variantId: variant_id, quantity: Number(quantity), returned: Number(returned ?? 0), amount: Number(amount) }))
  return productSales(lines, await catalogueSizes([...new Set(lines.flatMap((line) => line.productId ?? []))]))
}

/** Every size of these products as the catalogue has it now, in its order. */
async function catalogueSizes(productIds: readonly number[]): Promise<CatalogueSize[]> {
  if (!productIds.length) return []
  return db
    .select({
      productId: products.id,
      slug: products.slug,
      name: products.name,
      status: products.status,
      variantId: variants.id,
      colour: productColours.name,
      size: variants.size,
      sku: variants.sku,
      stock: variants.stock,
      offered: sql<boolean>`${variantOffered}`,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(inArray(products.id, [...productIds]))
    .orderBy(asc(products.id), asc(productColours.sort), asc(productColours.id), asc(variants.sort), asc(variants.id))
}
