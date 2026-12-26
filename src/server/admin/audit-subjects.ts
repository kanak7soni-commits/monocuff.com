import 'server-only'

import { and, desc, eq, inArray, or, sql } from 'drizzle-orm'
import { templateLabel } from '@/lib/admin-messages'
import { variantTitle } from '@/lib/admin-products'
import { auditSubjectHref } from '@/lib/admin-staff'
import { documentDefinition, isDocumentKey } from '@/lib/site/documents'
import { inSentence } from '@/ui/ShopTheLook/words'
import { formatMobile } from '../auth'
import { OWN_ADDRESS } from '../customer-data'
import { db } from '../db/client'
import { categories, collections, complaints, discounts, fabrics, media, orders, productColours, products, reviews, staff, staffActions, users, variants } from '../db/schema'
import { readStandingCollections } from '../listing-paths'
import { pageRows, storyRows } from '../site/rows'
import type { AuditEntry } from './audit'
import { currentFacts, readableTitle } from './site/engine'

/** What an entry is about: "Order SF-0421", "The Oxford Shirt in Sky, size M", "Delivery (page)". */
export interface AuditSubject {
  name: string
  /** Its page in the office; null when it has none, or no longer. */
  href: string | null
}

type Entry = Pick<AuditEntry, 'action' | 'entity' | 'entityId' | 'detail'>

/** What an entry on the shop as a whole is about (AuditEntity `site`); the sides say it themselves. */
const SHOP_LISTS: Record<string, AuditSubject> = {
  notices: { name: 'Office notices', href: '/admin/settings/notices' },
  opening: { name: 'Before you open', href: '/admin/settings#opening' },
}

const uuid = /^[0-9a-f-]{36}$/i
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)

/**
 * What each entry of the audit log is about, in the order given: its name today, or as it was when it
 * was removed. Null where the entry says it all (signing in, settings of the shop as a whole). The one
 * place these names are written, for History and for each staff member's activity.
 */
export async function subjectsOf(entries: readonly Entry[]): Promise<(AuditSubject | null)[]> {
  const about = (entity: string) => entries.filter((e) => e.entity === entity)
  const ids = (entity: string) => [...new Set(about(entity).map((e) => e.entityId))]
  const numbers = (entity: string) => ids(entity).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0)
  // Reads a table only when something in the list is in it.
  const read = <T>(wanted: readonly unknown[], query: () => PromiseLike<T[]>): PromiseLike<T[]> => (wanted.length ? query() : Promise.resolve([]))

  const slugs = ids('product')
  const productIds = [...new Set(about('product').map((e) => Number(e.detail.productId)).filter((n) => Number.isSafeInteger(n) && n > 0))]
  const variantIds = numbers('variant')
  const staffIds = ids('staff').filter((id) => uuid.test(id))
  const accountIds = ids('customer').filter((id) => uuid.test(id))
  const guests = ids('customer').filter((id) => /^91\d{10}$/.test(id)).map((id) => `+${id}`)
  const [productRows, variantRows, staffRows, accountRows, guestRows, pages, stories, mediaRows, categoryRows, collectionRows, fabricRows, discountRows, reviewRows, complaintRows] = await Promise.all([
    read(slugs, () => db.select({ id: products.id, slug: products.slug, name: products.name }).from(products).where(or(inArray(products.slug, slugs), inArray(products.id, productIds)))),
    read(variantIds, () =>
      db
        .select({
          id: variants.id,
          productName: products.name,
          colourName: productColours.name,
          size: variants.size,
          colours: sql<number>`(select count(*) from ${productColours} c where c.product_id = ${products.id})::int`,
        })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .innerJoin(productColours, eq(productColours.id, variants.colourId))
        .where(inArray(variants.id, variantIds)),
    ),
    read(staffIds, () => db.select({ id: staff.id, name: staff.name }).from(staff).where(inArray(staff.id, staffIds))),
    read(accountIds, () => db.select({ id: users.id, name: users.name, email: users.email, mobile: users.mobile }).from(users).where(inArray(users.id, accountIds))),
    read(guests, () => db.select({ mobile: orders.mobile, name: sql<string>`(array_agg(${OWN_ADDRESS}->>'fullName' order by ${orders.placedAt} desc nulls last))[1]` }).from(orders).where(inArray(orders.mobile, guests)).groupBy(orders.mobile)),
    read(about('page'), pageRows),
    read(about('story'), storyRows),
    read(numbers('media'), () => db.select({ id: media.id, name: media.name }).from(media).where(inArray(media.id, numbers('media')))),
    read(numbers('category'), () => db.select({ id: categories.id, name: categories.name }).from(categories).where(inArray(categories.id, numbers('category')))),
    // New in, Sale and All products have a row only once they have been changed.
    read(about('collection'), async () => [...(await db.select({ id: collections.id, slug: collections.slug, name: collections.name }).from(collections).where(eq(collections.side, 'men'))), ...(await readStandingCollections()).map((c) => ({ ...c, id: null }))]),
    read(about('fabric'), () => db.select({ id: fabrics.id, slug: fabrics.slug, name: fabrics.name }).from(fabrics)),
    read(numbers('discount'), () => db.select({ id: discounts.id }).from(discounts).where(inArray(discounts.id, numbers('discount')))),
    read(numbers('review'), () => db.select({ id: reviews.id }).from(reviews).where(inArray(reviews.id, numbers('review')))),
    read(ids('complaint'), () => db.select({ number: complaints.number }).from(complaints).where(inArray(complaints.number, ids('complaint')))),
  ])
  const facts = pages.length || stories.length ? await currentFacts() : null

  // Products and sizes deleted since are named by the entry of their deletion.
  const gone = { sizes: variantIds.filter((id) => !variantRows.some((v) => v.id === id)).map(String), products: productIds.filter((id) => !productRows.some((p) => p.id === id)).map(String) }
  const deletions = await read([...gone.sizes, ...gone.products], () =>
    db
      .select({ detail: staffActions.detail })
      .from(staffActions)
      .where(
        and(
          eq(staffActions.entity, 'product'),
          inArray(staffActions.action, ['product.deleted', 'product.part_deleted']),
          or(inArray(sql`${staffActions.detail}->>'productId'`, gone.products), ...gone.sizes.map((id) => sql`${staffActions.detail}->'sizes' ? ${id}`)),
        ),
      )
      .orderBy(desc(staffActions.id)),
  )
  const deletedProduct = (id: unknown) => text(deletions.find(({ detail }) => Number(id) && detail.name && Number(detail.productId) === Number(id))?.detail.name)
  const deletedSize = (id: string) => text(deletions.map(({ detail }) => (detail.sizes as Record<string, unknown> | undefined)?.[id]).find(Boolean))

  // A page's address and a story's can change, so the id the entry kept finds them first.
  const written = <Row extends { id: number; draft: unknown; published: unknown }>(entry: Entry, rows: readonly Row[], addressOf: (row: Row) => string, noun: string, screen: string): AuditSubject => {
    const id = Number(entry.detail.id)
    const row = rows.find((r) => r.id === id) ?? (id ? undefined : rows.find((r) => addressOf(r) === entry.entityId))
    if (!row || !facts) return { name: `${text(entry.detail.title) ?? entry.entityId} (${noun})`, href: null }
    return { name: `${readableTitle(row.draft, facts) || readableTitle(row.published, facts) || entry.entityId} (${noun})`, href: `${screen}/${row.id}` }
  }

  return entries.map((entry): AuditSubject | null => {
    const { action, entity, entityId, detail } = entry
    const id = encodeURIComponent(entityId)
    const named = (name: string | null | undefined, href: string | null = auditSubjectHref(entity, entityId)) => (name ? { name, href } : null)
    // A name kept with the entry, for something since removed.
    const kept = text(detail.name) ?? text(detail.title)
    const removed = named(kept, null)
    // By the number the entry kept: the address may have changed since, or be another's now. Without one, by its address.
    const isIt = (row: { id: number | null }, address: string, number: unknown) => (Number(number) ? row.id === Number(number) : address === entityId)
    switch (entity) {
      case 'order':
        if (entityId === 'gst') return { name: 'GST for a month', href: '/admin/orders/gst' }
        if (entityId === 'figures') return { name: 'Sales figures', href: '/admin/sales' }
        return entityId === 'list' ? { name: 'Orders', href: '/admin/orders' } : named(`Order ${entityId}`)
      case 'return':
        return entityId === 'list' ? { name: 'Returns', href: '/admin/returns' } : named(`Return ${entityId}`)
      case 'complaint':
        return named(`Complaint ${entityId}`, complaintRows.some((c) => c.number === entityId) ? `/admin/complaints/${id}` : null)
      case 'message':
        return typeof detail.template === 'string' ? { name: templateLabel(detail.template), href: null } : null
      case 'product': {
        const product = productRows.find((p) => isIt(p, p.slug, detail.productId))
        return product ? named(product.name, auditSubjectHref('product', product.slug)) : { name: deletedProduct(detail.productId) ?? kept ?? entityId, href: null }
      }
      case 'variant': {
        const v = variantRows.find((row) => row.id === Number(entityId))
        return v ? named(variantTitle(v.productName, v.size, Number(v.colours) > 1 ? v.colourName : null)) : named(deletedSize(entityId), null)
      }
      case 'staff':
        return named(staffRows.find((s) => s.id === entityId)?.name)
      case 'customer': {
        if (action === 'customer.samples_cleared') return null
        if (entityId === 'list') return { name: 'Customer list', href: '/admin/customers' }
        const account = accountRows.find((u) => u.id === entityId)
        if (account) return named(account.name ?? account.email ?? (account.mobile ? formatMobile(account.mobile) : 'Customer'), `/admin/customers/${id}`)
        const guest = guestRows.find((g) => g.mobile === `+${entityId}`)
        if (guest) return named(guest.name, `/admin/customers/${id}`)
        return { name: uuid.test(entityId) ? (text(detail.who) ?? 'Customer') : entityId, href: null }
      }
      case 'subscriber':
        return { name: entityId === 'list' ? 'Newsletter list' : entityId, href: '/admin/newsletter' }
      case 'document': {
        const definition = isDocumentKey(entityId) ? documentDefinition(entityId) : null
        return definition ? { name: definition.label, href: definition.officeHref } : null
      }
      case 'page':
        return written(entry, pages, (row) => row.href, 'page', '/admin/site/pages')
      case 'story':
        return written(entry, stories, (row) => row.slug, 'journal story', '/admin/site/journal')
      case 'media': {
        const photograph = mediaRows.find((m) => m.id === Number(entityId))
        return photograph ? named(photograph.name, `/admin/site/photographs/${id}`) : removed
      }
      case 'category': {
        const category = categoryRows.find((c) => c.id === Number(entityId))
        return category ? named(category.name, `/admin/categories/${id}`) : (removed ?? named(text(detail.slug), null))
      }
      case 'collection': {
        const collection = collectionRows.find((c) => isIt(c, `/men/${c.slug}`, detail.id))
        return collection ? named(collection.name, `/admin/site/collections/men/${collection.slug}`) : (removed ?? { name: entityId, href: null })
      }
      case 'fabric': {
        const fabric = fabricRows.find((f) => isIt(f, f.slug, detail.id))
        return fabric ? named(fabric.name, `/admin/fabrics/${fabric.id}`) : (removed ?? { name: entityId, href: null })
      }
      case 'address':
        return { name: entityId, href: '/admin/site/addresses' }
      case 'site':
        return SHOP_LISTS[entityId] ?? null
      case 'discount':
        return named(kept, discountRows.some((d) => d.id === Number(entityId)) ? `/admin/discounts/${id}` : null)
      case 'review':
        return named(kept && `Review of ${inSentence(kept)}`, reviewRows.some((r) => r.id === Number(entityId)) ? `/admin/reviews/${id}` : null)
      default:
        return null
    }
  })
}
