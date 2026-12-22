'use client'

import { useId, useState } from 'react'
import { saveCollectionProductsAction } from '@/app/actions/admin/site/collections'
import type { OpeningSort } from '@/lib/listing'
import { PICKED_PRODUCTS_MAX } from '@/lib/site/catalogue'
import type { SiteResult } from '@/server/admin/site/engine'
import type { PickedProduct } from '@/server/admin/site/products'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { AdminSection } from '@/ui/admin/AdminSection'
import { LeaveGuard, markEdited, useUnsavedChanges } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { ProductPicker } from '@/ui/admin/ProductPicker'
import { Button } from '@/ui/Button'
import { toast } from '@/ui/Toast'
import { opensWithNote, SOLD_OUT_LAST_NOTE } from './opens-with'
import styles from '../../_catalogue/catalogue.module.css'

export interface PickedProductsProps {
  slug: string
  name: string
  /** The products chosen, in order, drafts and those of a hidden category included. */
  products: readonly PickedProduct[]
  /** The order the owner has it open in, in place of this one. */
  opensWith?: OpeningSort
  soldOutLast: boolean
  canEdit: boolean
}

/** The products of a hand-picked collection, in order, saved together. Render it with a key of its products, so what another person saved opens afresh. */
export function PickedProducts({ slug, name, products, opensWith, soldOutLast, canEdit }: PickedProductsProps) {
  const id = `${useId()}products`
  const [chosen, setChosen] = useState<readonly PickedProduct[]>(products)
  const [saves, setSaves] = useState(0)
  const dirty = useUnsavedChanges(id, saves)
  const form = useAdminForm<SiteResult>(saveCollectionProductsAction, {
    onSuccess: (result) => {
      setSaves((n) => n + 1)
      toast({ message: result.message ?? 'Products saved.' })
    },
  })
  return (
    <AdminSection title="Products" description={`${opensWith ? opensWithNote(opensWith) : 'Customers see the products in this order.'}${soldOutLast ? ` ${SOLD_OUT_LAST_NOTE}` : ''} Each product also stays in its own category. One that is unpublished, or in a hidden category, is not shown in ${name}.`}>
      <OfficeForm id={id} onSubmit={form.onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="was" value={products.map((p) => p.slug).join()} />
        {/* Held while it is saved: the list is then drawn afresh from what was stored. */}
        <fieldset disabled={!canEdit || form.pending} className={styles.fields}>
          <legend className="visually-hidden">Products in {name}</legend>
          <ProductPicker
            legend={`Products in ${name}`}
            value={chosen}
            onChange={(next) => {
              setChosen(next)
              markEdited(id)
            }}
            max={PICKED_PRODUCTS_MAX}
            name="product"
          />
        </fieldset>
        <FormAlert form={form} summary />
        {canEdit ? (
          <div className={styles.actions}>
            <Button type="submit" variant="secondary" loading={form.pending} loadingLabel="Saving the products">
              Save products
            </Button>
            {dirty ? <span className={styles.muted}>Unsaved changes.</span> : null}
          </div>
        ) : null}
      </OfficeForm>
      <LeaveGuard active={dirty && canEdit} />
    </AdminSection>
  )
}
