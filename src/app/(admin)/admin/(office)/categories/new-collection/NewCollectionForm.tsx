'use client'

import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { addCollectionAction } from '@/app/actions/admin/site/collections'
import { CATEGORY_ADDRESS_MAX, categoryAddressProblem, suggestedCategoryAddress } from '@/lib/site/catalogue'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from '../../_catalogue/catalogue.module.css'

/** A hand-picked collection's name, address, introduction and visibility. Adding opens its page, where its products are chosen. */
export function NewCollectionForm({ taken }: { taken: readonly string[] }) {
  const router = useRouter()
  const id = useId()
  const [name, setName] = useState('')
  const [typed, setTyped] = useState<string | null>(null)
  const [left, setLeft] = useState(false)
  const form = useAdminForm<SiteResult<{ slug?: string }>>(addCollectionAction, {
    onSuccess: (result) => {
      toast({ message: result.message ?? 'Collection added.' })
      if (result.slug) router.replace(`/admin/site/collections/men/${result.slug}`)
    },
  })
  const address = typed ?? suggestedCategoryAddress(name)
  const problem = (left || typed !== null) && address ? categoryAddressProblem(address, 'men', taken) : null

  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.form}>
      {/* Held while it is added: what was typed then would be left behind as its own page opens. */}
      <fieldset disabled={form.pending} className={styles.fields}>
        <legend className="visually-hidden">New hand-picked collection</legend>
        <div className={styles.group}>
          <Field id={`${id}-name`} label="Name" hint="The heading of its page, for example The Office Edit. Up to 32 characters." error={form.errors.name}>
            {(p) => <TextInput {...p} name="name" value={name} maxLength={32} autoComplete="off" onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Field
            id={`${id}-slug`}
            label="Web address"
            hint={`Created from the name. It cannot be changed after the collection is added. Lower-case letters, numbers and hyphens, up to ${CATEGORY_ADDRESS_MAX} characters.`}
            error={form.errors.slug ?? problem ?? undefined}
          >
            {(p) => (
              <TextInput
                {...p}
                name="slug"
                prefix="/men/"
                value={address}
                maxLength={CATEGORY_ADDRESS_MAX}
                autoComplete="off"
                spellCheck={false}
                onBlur={() => setLeft(true)}
                onChange={(e) => setTyped(e.target.value.toLowerCase())}
              />
            )}
          </Field>
          <Field id={`${id}-introduction`} label="Introduction" optional hint="A sentence or two shown beside the heading. Up to 400 characters." error={form.errors.introduction}>
            {(p) => <Textarea {...p} name="introduction" maxLength={400} rows={3} />}
          </Field>
        </div>
        <div className={styles.group}>
          <h2 className={styles.groupTitle}>Visibility</h2>
          <Checkbox name="shown" label="Show in the shop" hint="Leave this unticked until you have chosen its products. You can show it on its own page." />
          <Checkbox name="addToMenu" defaultChecked label="Add to the menu" hint="Adds a link after the categories, hidden until the collection is shown. Move or rename it in Menus and footer." />
        </div>
      </fieldset>
      <FormAlert form={form} summary />
      <div className={styles.actions}>
        <Button type="submit" loading={form.pending} loadingLabel="Adding the collection">
          Add collection
        </Button>
      </div>
    </OfficeForm>
  )
}
