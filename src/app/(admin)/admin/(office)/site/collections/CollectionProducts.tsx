import Image from 'next/image'
import Link from 'next/link'
import { changeProductsAction } from '@/app/actions/admin/bulk'
import { moveProductAction, restoreAutomaticOrderAction } from '@/app/actions/admin/site/collections'
import type { OpeningSort } from '@/lib/listing'
import type { CollectionOrder } from '@/server/admin/site/collections'
import type { PickedProduct } from '@/server/admin/site/products'
import { ActionButton } from '@/ui/admin/ActionButton'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { Price } from '@/ui/Price'
import { inSentence } from '@/ui/ShopTheLook/words'
import { MoveButtons } from '../../_catalogue/MoveButtons'
import { badgeTick } from '../../products/badge-tick'
import { opensWithNote, SOLD_OUT_LAST_NOTE } from './opens-with'
import styles from '../../_catalogue/catalogue.module.css'

export interface CollectionProductsProps {
  /** The collection's address part and name. */
  slug: string
  name: string
  order: CollectionOrder
  /** The order the owner has it open in, in place of this one. */
  opensWith?: OpeningSort
  soldOutLast: boolean
  /** The same products, in the same order. */
  products: readonly PickedProduct[]
  canEdit: boolean
  /** Who may change products can take one out of New in here. */
  canRemove: boolean
}

function note({ kind, ownOrder }: CollectionOrder, name: string): string {
  if (kind === 'new-in' || kind === 'sale') {
    const automatic = kind === 'new-in' ? 'newest first' : 'with the largest reduction first'
    return ownOrder ? `${name} follows your order. Products added later appear first.` : `${name} is in automatic order, ${automatic}. Move a product to set your own order.`
  }
  return `The order customers see first, called Recommended in the shop. ${kind === 'all' ? 'Each category follows the same order.' : `The first product is also shown beside ${name} in the menu, unless you chose another picture there.`} New products appear first.`
}

/** The products of a collection in the order customers see first, each moved First, Up, Down or to a position, and saved at once. New in is also left here, one product at a time. */
export function CollectionProducts({ slug, name, order, opensWith, soldOutLast, products, canEdit, canRemove }: CollectionProductsProps) {
  const removes = order.kind === 'new-in' && canRemove
  return (
    <AdminSection
      title="Products"
      description={
        <>
          {opensWith ? opensWithNote(opensWith) : note(order, name)}
          {soldOutLast ? ` ${SOLD_OUT_LAST_NOTE}` : null}
          {removes ? (
            <>
              {' '}
              To add products, choose them in <Link href="/admin/products?new-in=out">Catalogue, Products</Link>, then Add to New in.
            </>
          ) : null}
        </>
      }
      actions={
        canEdit && order.ownOrder ? (
          <ActionButton label={order.kind === 'sale' ? 'Use largest reduction first' : 'Use newest first'} pendingLabel="Saving order" action={restoreAutomaticOrderAction} hidden={{ slug }} variant="secondary" />
        ) : undefined
      }
    >
      <DataTable<PickedProduct>
        caption={`Products in ${name}, in order`}
        rows={products}
        rowKey={(p) => p.slug}
        empty={<p className={styles.note}>There are no published products in {name}.</p>}
        columns={[
          {
            key: 'name',
            header: 'Product',
            phone: 'title',
            cell: (p) => (
              <span className={styles.product}>
                <span className={styles.productPhoto}>{p.image ? <Image src={p.image.src} alt="" width={48} height={60} sizes="48px" className={styles.productImage} /> : null}</span>
                <span className={styles.productWords}>
                  <Link href={`/admin/products/${p.slug}`} className={styles.name}>
                    {p.name}
                  </Link>
                  <span className={styles.muted}>{p.fabricLine}</span>
                </span>
              </span>
            ),
          },
          { key: 'price', header: 'Price', width: '20%', cell: (p) => <Price amount={p.price} was={p.priorPrice} size="sm" /> },
          ...(canEdit
            ? [
                {
                  key: 'order',
                  header: 'Position',
                  width: removes ? '34%' : '40%',
                  cell: (p: PickedProduct) => {
                    const index = products.indexOf(p)
                    return <MoveButtons name={inSentence(p.name)} first={index === 0} last={index === products.length - 1} place={{ index, count: products.length }} action={moveProductAction} hidden={{ slug, product: p.slug }} />
                  },
                },
              ]
            : []),
          ...(removes
            ? [
                {
                  key: 'remove',
                  header: 'Remove',
                  cell: (p: PickedProduct) => (
                    <ConfirmDialog
                      trigger={{ label: `Remove from ${name}`, variant: 'text', hiddenText: `: ${p.name}` }}
                      title={`Remove ${inSentence(p.name)} from ${name}?`}
                      confirmLabel={`Remove from ${name}`}
                      pendingLabel={`Removing from ${name}`}
                      fields={badgeTick([{ isNew: true, badge: p.badge ?? null }])}
                      hidden={{ change: 'not-new-in', products: p.slug }}
                      action={changeProductsAction}
                    >
                      <p>It stays in the shop, in its own category.</p>
                    </ConfirmDialog>
                  ),
                },
              ]
            : []),
        ]}
      />
    </AdminSection>
  )
}
