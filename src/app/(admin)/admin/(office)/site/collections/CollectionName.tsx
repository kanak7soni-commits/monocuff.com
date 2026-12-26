'use client'

import { useId } from 'react'
import { renameCollectionAction } from '@/app/actions/admin/site/collections'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConflictNotice, LeaveGuard, useDocumentState } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { InSentenceField } from '../../_catalogue/InSentenceField'
import styles from '../../_catalogue/catalogue.module.css'

export interface CollectionNameProps {
  slug: string
  name: string
  /** Its name as it reads inside a sentence; null works it out. Asked of a hand-picked collection only. */
  inSentence?: string | null
  version: number
  readOnly: boolean
}

/** The name of a collection that is not a category, saved at once: its heading and the menu links that read the old name follow. */
export function CollectionName({ slug, name, inSentence, version, readOnly }: CollectionNameProps) {
  const id = useId()
  const doc = useDocumentState({ name, inSentence: inSentence ?? '' }, version)
  const form = useAdminForm<SiteResult>(renameCollectionAction, {
    onSuccess: (result) => {
      doc.saved(result)
      toast({ message: result.message ?? 'Name saved.' })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  return (
    <>
      <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="version" value={doc.version} />
        <fieldset disabled={readOnly} className={styles.fields}>
          <legend className="visually-hidden">Name</legend>
          <Field id={`${id}-name`} label="Name" hint="The heading of the page, and its links in the menus. Up to 32 characters." error={form.errors.name}>
            {(p) => <TextInput {...p} name="name" value={doc.value.name} maxLength={32} autoComplete="off" onChange={(e) => doc.setValue((v) => ({ ...v, name: e.target.value }))} />}
          </Field>
          {inSentence === undefined ? null : (
            <InSentenceField id={`${id}-inSentence`} name={doc.value.name} value={doc.value.inSentence} error={form.errors.inSentence} onChange={(next) => doc.setValue((v) => ({ ...v, inSentence: next }))} />
          )}
        </fieldset>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        {readOnly ? null : (
          <div className={styles.actions}>
            <Button type="submit" variant="secondary" loading={form.pending} loadingLabel="Saving name">
              Save name
            </Button>
          </div>
        )}
      </OfficeForm>
      <LeaveGuard active={doc.edited && !readOnly} />
    </>
  )
}
