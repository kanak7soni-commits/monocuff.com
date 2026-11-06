'use client'

import { useRouter } from 'next/navigation'
import { removePhotographAction, updatePhotographAction } from '@/app/actions/admin/site/photographs'
import type { AdminResult } from '@/lib/admin-result'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { UploadPhoto } from '@/ui/admin/PhotoPicker'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'
import { toast } from '@/ui/Toast'
import styles from './photographs.module.css'

/** The library's upload: the photograph joins the list at once. */
export function UploadSection() {
  const router = useRouter()
  return (
    <div className={styles.uploadBox}>
      <UploadPhoto
        onUploaded={(photo, message) => {
          toast({ message, action: photo.id != null ? { label: 'Open it', href: `/admin/site/photographs/${photo.id}` } : undefined })
          router.refresh()
        }}
      />
    </div>
  )
}

/** An uploaded photograph's name, suggested description and credit. */
export function PhotographDetailsForm({ id, name, alt, credit }: { id: number; name: string; alt: string; credit: string | null }) {
  const form = useAdminForm<AdminResult>(updatePhotographAction)
  return (
    <form onSubmit={form.onSubmit} noValidate className={styles.details}>
      <input type="hidden" name="id" value={id} />
      <Field id="photo-name" label="Name" hint="What staff find it by." error={form.errors.name}>
        {(p) => <TextInput {...p} name="name" defaultValue={name} maxLength={80} />}
      </Field>
      <Field id="photo-alt" label="Description" hint="Offered when it is chosen; each page, story or home page keeps its own." error={form.errors.alt}>
        {(p) => <Textarea {...p} name="alt" defaultValue={alt} rows={3} maxLength={300} />}
      </Field>
      <Field id="photo-credit" label="Photograph by" optional hint="Shown under the photograph on the home pages. The Credits page is edited in Site, Pages." error={form.errors.credit}>
        {(p) => <TextInput {...p} name="credit" defaultValue={credit ?? ''} maxLength={80} />}
      </Field>
      <FormAlert form={form} />
      <div>
        <Button type="submit" loading={form.pending} loadingLabel="Saving the details">
          Save details
        </Button>
      </div>
    </form>
  )
}

/** Remove from the library, asked first; refused while the photograph is used (the server checks again). */
export function RemovePhotograph({ id, name }: { id: number; name: string }) {
  const router = useRouter()
  return (
    <ConfirmDialog
      title={`Remove ${name} from the library?`}
      confirmLabel="Remove from the library"
      pendingLabel="Removing the photograph"
      cancelLabel="Keep it"
      trigger={{ label: 'Remove from the library', variant: 'text' }}
      hidden={{ id: String(id) }}
      action={removePhotographAction}
      onDone={(result) => {
        toast({ message: result.message ?? 'The photograph is removed from the library.' })
        router.push('/admin/site/photographs')
      }}
    >
      <p>It is not used anywhere now, so nothing on the shop changes. Earlier versions of pages that used it can still be restored.</p>
    </ConfirmDialog>
  )
}
