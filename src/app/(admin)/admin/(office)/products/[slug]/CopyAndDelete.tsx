'use client'

import { useId, useState } from 'react'
import { deleteProductAction, duplicateProductAction } from '@/app/actions/admin/products'
import { slugify } from '@/lib/admin-products'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { FormDialog, type FormDialogFieldsProps } from '@/ui/admin/FormDialog'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { inSentence } from '@/ui/ShopTheLook/words'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'

/** Duplicate: a new draft with this product's words, price, colours and sizes, under a name of its own. Opens the copy. */
export function DuplicateProduct({ slug, name, photographs }: { slug: string; name: string; photographs: number }) {
  const router = useRouterHere()
  return (
    <FormDialog
      title={`Duplicate ${inSentence(name)}`}
      confirmLabel="Save draft"
      pendingLabel="Saving draft"
      trigger={{ label: 'Duplicate', variant: 'text' }}
      hidden={{ product: slug }}
      action={duplicateProductAction}
      intro={<p>The new draft takes this product’s details, price, colours, sizes and measurements, with 0 in stock. Its sale price and badge are not copied.</p>}
      fieldNames={['name', 'slug', 'styleCode']}
      onDone={(result) => {
        if (result.message) toast({ message: result.message })
        if ('slug' in result && typeof result.slug === 'string') router.push(`/admin/products/${result.slug}`)
      }}
    >
      {(props) => <DuplicateFields {...props} photographs={photographs} />}
    </FormDialog>
  )
}

function DuplicateFields({ errors, pending, photographs }: FormDialogFieldsProps & { photographs: number }) {
  const id = useId()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState<string | null>(null)
  return (
    <>
      <Field id={`${id}-name`} label="Name" hint="For example The Oxford Shirt." error={errors.name}>
        {(f) => <TextInput {...f} name="name" value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={80} autoComplete="off" disabled={pending} data-autofocus />}
      </Field>
      <Field id={`${id}-slug`} label="Web address" hint="It can be changed later." error={errors.slug}>
        {(f) => (
          <TextInput {...f} name="slug" prefix="/products/" value={slug ?? slugify(name)} onChange={(e) => setSlug(e.currentTarget.value)} maxLength={80} autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={pending} />
        )}
      </Field>
      <Field id={`${id}-styleCode`} label="Style code" optional hint="Used to create the SKU of every size. Leave blank to create it from the name." error={errors.styleCode}>
        {(f) => <TextInput {...f} name="styleCode" maxLength={20} autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={pending} />}
      </Field>
      {photographs ? <Checkbox name="photographs" label="Copy the photographs" hint="Replace any that do not show the new product." disabled={pending} /> : null}
    </>
  )
}

/** Delete, asked first; then back to the list (this product's page has nothing left to show). */
export function DeleteProduct({ slug, name }: { slug: string; name: string }) {
  const router = useRouterHere()
  return (
    <ConfirmDialog
      title={`Delete ${inSentence(name)}?`}
      confirmLabel={`Delete ${inSentence(name)}`}
      pendingLabel="Deleting product"
      trigger={{ label: 'Delete', variant: 'text' }}
      hidden={{ product: slug }}
      action={deleteProductAction}
      onDone={(result) => {
        if (result.message) toast({ message: result.message })
        router.replace('/admin/products')
      }}
    >
      <p>Its details, colours, sizes, stock and photographs will be deleted. This cannot be undone. To remove it from the shop and keep its details, archive it instead.</p>
    </ConfirmDialog>
  )
}
