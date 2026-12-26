'use client'

import Image from 'next/image'
import { useId, useRef, useState } from 'react'
import { removePhotographAction, replacePhotographAction, savePhotographDetailsAction, updatePhotographAction } from '@/app/actions/admin/site/photographs'
import { IMAGE_MIN_WIDTH } from '@/lib/admin-products'
import type { AdminResult } from '@/lib/admin-result'
import { FORM_KEY, newFormKey } from '@/lib/form-key'
import { PHOTO_ACCEPT, preparePhotograph, sendPhotograph } from '@/lib/photo-file'
import { mediaDetailsSchema, mediaDetailsSeen, nameFromFile, type LibraryPhoto } from '@/lib/site/media'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { LeaveGuard } from '@/ui/admin/DraftBar'
import { OfficeForm, WhenReady } from '@/ui/admin/OfficeForm'
import { PHOTO_UPLOAD_PATH, PhotoPicker, type PickedPhoto } from '@/ui/admin/PhotoPicker'
import { useRefresh } from '@/ui/admin/useRefresh'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'
import { toast } from '@/ui/Toast'
import styles from './photographs.module.css'

const NAME_HINT = 'Used to find it in the library.'
const ALT_HINT = 'What the photograph shows, for customers who cannot see it. You can change it on each page that uses the photograph.'
const CREDIT_HINT = 'Shown under the photograph on the home page. To add the name to the Credits page, edit it in Site, Pages.'

/** A photograph just uploaded, with its details as they are typed, and as they were uploaded (`seen`). */
type Added = Pick<LibraryPhoto, 'src' | 'width' | 'height'> & { id: number; name: string; alt: string; credit: string; seen: string }

/**
 * The library's upload: one photograph or several, sent as soon as they are chosen, each reduced in
 * the browser first (src/lib/photo-file.ts). Their details follow, one form for all of them; left
 * unsaved, the photographs are in the library all the same, listed as without a description.
 */
export function UploadSection() {
  const id = useId()
  const refresh = useRefresh()
  const [added, setAdded] = useState<Added[]>([])
  const [rejected, setRejected] = useState<{ name: string; message: string }[]>([])
  const [working, setWorking] = useState<string | null>(null)
  // A file keeps its key until it is in the library: chosen again after a lost connection, it is added once.
  const keys = useRef(new Map<string, string>())
  const form = useAdminForm<AdminResult>(savePhotographDetailsAction, {
    onSuccess: (result) => {
      // Those sent are done. One added since, or with its details changed since, stays for the next save.
      setAdded((all) => all.filter((photo) => !added.includes(photo)))
      toast({ message: result.message ?? 'Photograph details saved.' })
      void refresh()
    },
  })

  async function send(files: FileList | null) {
    const list = [...(files ?? [])]
    if (!list.length) return
    const refused: { name: string; message: string }[] = []
    let sent = 0
    for (const [index, file] of list.entries()) {
      setWorking(list.length === 1 ? 'Uploading the photograph' : `Uploading photograph ${index + 1} of ${list.length}`)
      const prepared = await preparePhotograph(file)
      if (!prepared.ok) {
        refused.push({ name: file.name, message: prepared.message })
        continue
      }
      const same = [file.name, file.size, file.lastModified].join('/')
      const key = keys.current.get(same) ?? newFormKey()
      keys.current.set(same, key)
      const data = new FormData()
      data.set(FORM_KEY, key)
      data.set('name', nameFromFile(file.name))
      data.set('file', prepared.file)
      const result = await sendPhotograph<{ photo: LibraryPhoto }>(PHOTO_UPLOAD_PATH, data)
      if (!result.ok) {
        refused.push({ name: file.name, message: result.fieldErrors ? Object.values(result.fieldErrors).join(' ') : result.message })
        continue
      }
      sent++
      keys.current.delete(same)
      const { photo } = result
      setAdded((all) => [...all, { id: photo.id!, src: photo.src, width: photo.width, height: photo.height, name: photo.name, alt: photo.alt, credit: photo.credit ?? '', seen: mediaDetailsSeen(photo) }])
    }
    setRejected(refused)
    setWorking(null)
    if (sent) {
      toast({ message: sent === 1 ? 'Photograph added to the library.' : `${sent} photographs added to the library.` })
      void refresh()
    }
  }

  const change = (photo: number, fields: Partial<Added>) => setAdded((all) => all.map((item) => (item.id === photo ? { ...item, ...fields } : item)))

  return (
    <div className={styles.uploadBox}>
      <WhenReady>
        <Field
          id={`${id}files`}
          label="Photographs to upload"
          hint={`JPEG, PNG or WebP, at least ${IMAGE_MIN_WIDTH.toLocaleString('en-IN')} pixels wide. You can choose several at once. Large photographs are resized automatically.`}
        >
          {(p) => (
            <input
              {...p}
              type="file"
              multiple
              accept={PHOTO_ACCEPT}
              className={styles.file}
              disabled={Boolean(working)}
              onChange={(event) => {
                const input = event.currentTarget
                void send(input.files).then(() => {
                  input.value = ''
                })
              }}
            />
          )}
        </Field>
      </WhenReady>
      <p role="status" className={styles.meta}>
        {working}
      </p>
      {rejected.length ? (
        <ul role="alert" className={styles.rejected}>
          {rejected.map((file, index) => (
            <li key={index}>
              {file.name}: {file.message}
            </li>
          ))}
        </ul>
      ) : null}
      {added.length ? (
        <>
          <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.details}>
            <input type="hidden" name="photos" value={JSON.stringify(added.map(({ id: photo, name, alt, credit, seen }) => ({ id: photo, name, alt, credit, seen })))} />
            <p>{added.length === 1 ? 'The photograph is in the library. Add its description now, or later from its own page.' : 'The photographs are in the library. Add their descriptions now, or later from each photograph’s own page.'}</p>
            <ul className={styles.added} aria-label="Photographs added">
              {added.map((photo, index) => (
                <li key={photo.id} className={styles.addedRow}>
                  <Image src={photo.src} alt="" width={photo.width} height={photo.height} sizes="120px" quality={60} className={styles.addedImage} />
                  <div role="group" aria-label={photo.name || `Photograph ${index + 1}`} className={styles.addedFields}>
                    <Field id={`${id}name${photo.id}`} label="Name" hint={index === 0 ? NAME_HINT : undefined} error={form.errors[`${photo.id}.name`]}>
                      {(p) => <TextInput {...p} name={`${photo.id}.name`} value={photo.name} maxLength={80} autoComplete="off" onChange={(e) => change(photo.id, { name: e.target.value })} />}
                    </Field>
                    <Field id={`${id}alt${photo.id}`} label="Description" hint={index === 0 ? ALT_HINT : undefined} error={form.errors[`${photo.id}.alt`]}>
                      {(p) => <Textarea {...p} name={`${photo.id}.alt`} value={photo.alt} rows={2} maxLength={300} onChange={(e) => change(photo.id, { alt: e.target.value })} />}
                    </Field>
                    <Field id={`${id}credit${photo.id}`} label="Photograph by" optional hint={index === 0 ? CREDIT_HINT : undefined} error={form.errors[`${photo.id}.credit`]}>
                      {(p) => <TextInput {...p} name={`${photo.id}.credit`} value={photo.credit} maxLength={80} autoComplete="off" onChange={(e) => change(photo.id, { credit: e.target.value })} />}
                    </Field>
                  </div>
                </li>
              ))}
            </ul>
            <FormAlert form={form} />
            <div>
              <Button type="submit" loading={form.pending} loadingLabel="Saving details">
                Save details
              </Button>
            </div>
          </OfficeForm>
          <LeaveGuard active={added.some((photo) => photo.alt.trim() !== '')} />
        </>
      ) : null}
    </div>
  )
}

/**
 * Another photograph in place of this one everywhere the site uses it: chosen from the library or
 * uploaded, with the description that goes with it.
 */
export function ReplacePhotograph({ src, name, places }: { src: string; name: string; places: string }) {
  const refresh = useRefresh()
  const [open, setOpen] = useState(false)
  const [photo, setPhoto] = useState<PickedPhoto | null>(null)
  const form = useAdminForm<AdminResult>(replacePhotographAction, {
    onSuccess: (result) => {
      setOpen(false)
      setPhoto(null)
      toast({ message: result.message ?? 'Photograph replaced.' })
      void refresh()
    },
  })
  if (!open) {
    return (
      <div>
        <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
          Replace this photograph everywhere
        </Button>
      </div>
    )
  }
  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.details} aria-label={`Replace ${name}`}>
      <input type="hidden" name="from" value={src} />
      {/* Held while it is replaced: the form closes once it has been. */}
      <div inert={form.pending}>
        <PhotoPicker legend="Replacement" value={photo} onChange={setPhoto} errors={{ src: form.errors['photo.src'], alt: form.errors['photo.alt'] }} canUpload name="photo" />
      </div>
      <p className={styles.meta}>
        It will be shown in {places}. Pages in the shop change immediately, and drafts stay drafts. The crop returns to the centre, and titles and captions stay as they are, so please check them afterwards.
      </p>
      <FormAlert form={form} />
      <div className={styles.buttons}>
        <Button type="submit" loading={form.pending} loadingLabel="Replacing photograph">
          Replace everywhere
        </Button>
        <Button
          type="button"
          variant="text"
          onClick={() => {
            setOpen(false)
            setPhoto(null)
          }}
        >
          Cancel
        </Button>
      </div>
    </OfficeForm>
  )
}

type Typed = { name: string; alt: string; credit: string }

/** What is typed, as it would be saved. */
function asSaved(typed: Typed): string {
  const read = mediaDetailsSchema.safeParse(typed)
  return mediaDetailsSeen(read.success ? read.data : { ...typed, credit: typed.credit || null })
}

/**
 * An uploaded photograph's name, suggested description and credit. What is typed stays when the page is read again,
 * and is sent with the details it began with (`seen`), so that a change someone else has saved since is not written over.
 */
export function PhotographDetailsForm({ id, name, alt, credit }: { id: number; name: string; alt: string; credit: string | null }) {
  const stored = mediaDetailsSeen({ name, alt, credit })
  const [read, setRead] = useState(stored)
  const [seen, setSeen] = useState(stored)
  const [typed, setTyped] = useState<Typed>({ name, alt, credit: credit ?? '' })
  const now = asSaved(typed)
  if (read !== stored) {
    setRead(stored)
    if (now === seen || now === stored) {
      setSeen(stored)
      setTyped({ name, alt, credit: credit ?? '' })
    }
  }
  const form = useAdminForm<AdminResult>(updatePhotographAction, {
    onSuccess: (result) => {
      // As it was sent: something typed since is the next change.
      setSeen(now)
      toast({ message: result.message ?? 'Photograph details saved.' })
    },
  })
  const change = (fields: Partial<Typed>) => setTyped((all) => ({ ...all, ...fields }))
  return (
    <>
      <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.details}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="seen" value={seen} />
        <Field id="photo-name" label="Name" hint={NAME_HINT} error={form.errors.name}>
          {(p) => <TextInput {...p} name="name" value={typed.name} maxLength={80} autoComplete="off" onChange={(e) => change({ name: e.target.value })} />}
        </Field>
        <Field id="photo-alt" label="Description" hint={ALT_HINT} error={form.errors.alt}>
          {(p) => <Textarea {...p} name="alt" value={typed.alt} rows={3} maxLength={300} onChange={(e) => change({ alt: e.target.value })} />}
        </Field>
        <Field id="photo-credit" label="Photograph by" optional hint={CREDIT_HINT} error={form.errors.credit}>
          {(p) => <TextInput {...p} name="credit" value={typed.credit} maxLength={80} autoComplete="off" onChange={(e) => change({ credit: e.target.value })} />}
        </Field>
        <FormAlert form={form} />
        <div>
          <Button type="submit" loading={form.pending} loadingLabel="Saving details">
            Save details
          </Button>
        </div>
      </OfficeForm>
      <LeaveGuard active={now !== seen} />
    </>
  )
}

/** Remove photograph, asked first; refused while the photograph is used (the server checks again). */
export function RemovePhotograph({ id, name }: { id: number; name: string }) {
  const router = useRouterHere()
  return (
    <ConfirmDialog
      title={`Remove ${name} from the library?`}
      confirmLabel="Remove photograph"
      pendingLabel="Removing photograph"
      cancelLabel="Cancel"
      trigger={{ label: 'Remove photograph', variant: 'text' }}
      hidden={{ id: String(id) }}
      action={removePhotographAction}
      onDone={(result) => {
        toast({ message: result.message ?? 'Photograph removed from the library.' })
        router.push('/admin/site/photographs')
      }}
    >
      <p>This photograph is not in use, so the shop does not change. Earlier versions of pages that used it can still be restored.</p>
    </ConfirmDialog>
  )
}
