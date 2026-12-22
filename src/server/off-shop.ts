import 'server-only'

import { sql } from 'drizzle-orm'
import { categories, productColours, productImages, products, variants } from './db/schema'

/**
 * SQL: the product's category is shown on the shop (Catalogue, Categories). With the product active
 * and its side open, that is the sellable rule (`sellableWhere` in ./catalog.ts). Kept here, apart
 * from the cached reads, because src/proxy.ts needs it before any page renders (./product-paths.ts).
 */
export const categoryShown = sql`not exists (select 1 from ${categories} hc where hc.id = ${products}.${sql.identifier('category_id')} and hc.hidden)`

/*
 * What a product offers (Catalogue, Products: its colours and sizes): a colour, a size in every
 * colour and one colour in one size can each be taken off the shop, and are then nowhere on it
 * while their orders and history stay. Columns are written with their tables, for use in subqueries.
 */
const column = (table: typeof variants | typeof productColours | typeof productImages, name: string) => sql`${table}.${sql.identifier(name)}`

/** SQL: the size (`variants`) is offered in the shop: neither it, its size nor its colour is hidden. */
export const variantOffered = sql`(not ${column(variants, 'hidden')} and not ${column(variants, 'size_hidden')} and not exists (select 1 from ${productColours} hc where hc.id = ${column(variants, 'colour_id')} and hc.hidden))`

/** SQL: the size may be sent out in an exchange: a customer who bought a colour since taken off the shop still has its sizes. */
export const exchangeOffered = sql`(not ${column(variants, 'hidden')} and not ${column(variants, 'size_hidden')})`

/** SQL: the colour (`product_colours`) is offered in the shop, in at least one size. */
export const colourOffered = sql`(not ${column(productColours, 'hidden')} and exists (select 1 from ${variants} ov where ov.colour_id = ${column(productColours, 'id')} and not ov.hidden and not ov.size_hidden))`

/** SQL: the photograph (`product_images`) shows a colour offered in the shop, or every colour. */
export const photographOffered = sql`(${column(productImages, 'colour_id')} is null or exists (select 1 from ${productColours} oc join ${variants} ov on ov.colour_id = oc.id where oc.id = ${column(productImages, 'colour_id')} and not oc.hidden and not ov.hidden and not ov.size_hidden))`

/** SQL: every size of the product (`products`) offered in the shop is at 0, so its card says "Sold out". */
export const productSoldOut = sql<boolean>`coalesce((select bool_and(${column(variants, 'stock')} <= 0) from ${variants} where ${column(variants, 'product_id')} = ${products}.${sql.identifier('id')} and ${variantOffered}), false)`

/** SQL: how many colours the product (`products`) is offered in: a message names the colour when there is a choice. */
export const coloursOffered = sql<number>`(select count(*) from ${productColours} c where c.product_id = ${products}.${sql.identifier('id')} and not c.hidden)::int`
