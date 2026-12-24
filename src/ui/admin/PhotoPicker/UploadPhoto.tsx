'use client'

import { useId, useRef, useState } from 'react'
import { IMAGE_MIN_WIDTH } from '@/lib/admin-products'
import { FORM_KEY, newFormKey } from '@/lib/form-key'
import { PHOTO_ACCEPT, preparePhotograph, sendPhotograph } from '@/lib/photo-file'
import { altProblem } from '@/lib/site/fields'
import type { LibraryPhoto } from '@/lib/site/media'
import { useLateRefusal } from '@/ui/admin/useLateRefusal'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'
import styles from './PhotoPicker.module.css'

/** Where the library's uploads go (a route handler: a photograph is larger than a Server Action takes). */
export const PHOTO_UPLOAD_PATH = '/admin/site/photographs/upload'

/**
 * Uploads a photograph to the library: the file (reduced in the browser before it is sent, and saved
 * 2,000 px wide), a name to find it by, the description for customers who cannot see it, and who
 * took it. Not a <form> of its own, so it can sit inside an editor's form (in PhotoPicker's panel):
 * its fields have no names and the button sends them itself. Problems are shown beside each field
 * and focus moves to the first; whoever has closed the panel meanwhile is told in a message.
 */
export function UploadPhoto({ onUploaded, submitLabel = 'Upload photograph' }: { onUploaded: (photo: LibraryPhoto, message: string) => void; submitLabel?: string }) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const late = useLateRefusal()
  const fileRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [alt, setAlt] = useState('')
  const [credit, setCredit] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // The same until it is in the library: sent again after a lost connection, it is added once.
  const formKey = useRef<string | null>(null)

  function focusFirst(found: Record<string, string>) {
    window.setTimeout(() => {
      const order = ['file', 'name', 'alt', 'credit']
      const first = order.find((key) => found[key])
      if (first) box.current?.querySelector<HTMLElement>(`[data-upload="${first}"]`)?.focus()
    }, 0)
  }

  async function upload() {
    if (pending) return
    const file = fileRef.current?.files?.[0]
    const local: Record<string, string> = {}
    if (!file) local.file = 'Choose a photograph to upload.'
    if (!name.trim()) local.name = 'Enter a name for the photograph.'
    const undescribed = altProblem(alt)
    if (undescribed) local.alt = undescribed
    if (Object.keys(local).length) {
      setErrors(local)
      setProblem(null)
      focusFirst(local)
      return
    }
    const from = late.madeOn(box.current, submitLabel)
    setPending(true)
    const prepared = await preparePhotograph(file!)
    if (!prepared.ok) {
      setPending(false)
      setErrors({ file: prepared.message })
      setProblem(null)
      focusFirst({ file: prepared.message })
      return
    }
    const data = new FormData()
    data.set(FORM_KEY, (formKey.current ??= newFormKey()))
    data.set('file', prepared.file)
    data.set('name', name)
    data.set('alt', alt)
    data.set('credit', credit)
    const answer = await sendPhotograph<{ photo: LibraryPhoto }>(PHOTO_UPLOAD_PATH, data)
    setPending(false)
    if (answer.ok) {
      formKey.current = null
      setErrors({})
      setProblem(null)
      setName('')
      setAlt('')
      setCredit('')
      if (fileRef.current) fileRef.current.value = ''
      onUploaded(answer.photo, answer.message ?? 'Photograph uploaded.')
    } else {
      const found = answer.fieldErrors ?? {}
      setErrors(found)
      setProblem(Object.keys(found).length ? null : answer.message)
      if (!late.tell(answer, from)) focusFirst(found)
    }
  }

  return (
    <div ref={box} className={styles.upload}>
      <Field id={`${id}-file`} label="Photograph" hint={`JPEG, PNG or WebP, at least ${IMAGE_MIN_WIDTH.toLocaleString('en-IN')} pixels wide. A large photograph is resized automatically.`} error={errors.file}>
        {(p) => <input {...p} ref={fileRef} data-upload="file" type="file" accept={PHOTO_ACCEPT} className={styles.file} />}
      </Field>
      <Field id={`${id}-name`} label="Name" hint="Used to find it in the library, for example Oxford shirt cuff, October." error={errors.name}>
        {(p) => (
          <TextInput
            {...p}
            data-upload="name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
          />
        )}
      </Field>
      <Field id={`${id}-alt`} label="Description" hint="What the photograph shows, for customers who cannot see it. You can change it on each page that uses the photograph." error={errors.alt}>
        {(p) => <Textarea {...p} data-upload="alt" value={alt} maxLength={300} rows={3} onChange={(e) => setAlt(e.target.value)} />}
      </Field>
      <Field id={`${id}-credit`} label="Photograph by" optional hint="Shown under the photograph on the home page. To add the name to the Credits page, edit it in Site, Pages." error={errors.credit}>
        {(p) => (
          <TextInput
            {...p}
            data-upload="credit"
            value={credit}
            maxLength={80}
            onChange={(e) => setCredit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
          />
        )}
      </Field>
      {problem ? (
        <p role="alert" className={styles.problem}>
          {problem}
        </p>
      ) : null}
      <Button type="button" variant="secondary" onClick={upload} loading={pending} loadingLabel="Uploading photograph">
        {submitLabel}
      </Button>
    </div>
  )
}
