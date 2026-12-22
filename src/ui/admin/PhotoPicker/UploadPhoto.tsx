'use client'

import { useId, useRef, useState } from 'react'
import { IMAGE_MAX_BYTES, IMAGE_TYPES } from '@/lib/admin-products'
import type { LibraryPhoto } from '@/lib/site/media'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'
import styles from './PhotoPicker.module.css'

/** Where the library's uploads go (a route handler: a photograph can be up to 15 MB). */
export const PHOTO_UPLOAD_PATH = '/admin/site/photographs/upload'

type UploadAnswer = { ok: true; message: string; photo: LibraryPhoto } | { ok: false; message: string; fieldErrors?: Record<string, string> }

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

/**
 * Uploads a photograph to the library: the file (JPEG, PNG or WebP up to 15 MB; made 2,000 px wide
 * on the server), a name to find it by, the description for customers who cannot see it, and who
 * took it. Not a <form> of its own, so it can sit inside an editor's form (in PhotoPicker's panel):
 * its fields have no names and the button sends them itself. Problems are shown beside each field
 * and focus moves to the first.
 */
export function UploadPhoto({ onUploaded, submitLabel = 'Upload photograph' }: { onUploaded: (photo: LibraryPhoto, message: string) => void; submitLabel?: string }) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [alt, setAlt] = useState('')
  const [credit, setCredit] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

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
    else if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) local.file = 'Choose a JPEG, PNG or WebP photograph.'
    else if (file.size > IMAGE_MAX_BYTES) local.file = `The file is ${megabytes(file.size)}. Choose a photograph of 15 MB or less.`
    if (!name.trim()) local.name = 'Enter a name for the photograph.'
    if (Object.keys(local).length) {
      setErrors(local)
      setProblem(null)
      focusFirst(local)
      return
    }
    const data = new FormData()
    data.set('file', file!)
    data.set('name', name)
    data.set('alt', alt)
    data.set('credit', credit)
    setPending(true)
    try {
      const response = await fetch(PHOTO_UPLOAD_PATH, { method: 'POST', body: data, credentials: 'same-origin' })
      const answer = (await response.json().catch(() => ({ ok: false, message: 'The photograph could not be uploaded. Please try again.' }))) as UploadAnswer
      if (answer.ok) {
        setErrors({})
        setProblem(null)
        setName('')
        setAlt('')
        setCredit('')
        if (fileRef.current) fileRef.current.value = ''
        onUploaded(answer.photo, answer.message)
      } else {
        const found = answer.fieldErrors ?? {}
        setErrors(found)
        setProblem(Object.keys(found).length ? null : answer.message)
        focusFirst(found)
      }
    } catch {
      setProblem('The photograph could not be uploaded. Please check your connection and try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div ref={box} className={styles.upload}>
      <Field id={`${id}-file`} label="Photograph" hint="A JPEG, PNG or WebP photograph up to 15 MB, at least 1,000 pixels wide. It is resized to 2,000 pixels wide." error={errors.file}>
        {(p) => <input {...p} ref={fileRef} data-upload="file" type="file" accept={IMAGE_TYPES.join(',')} className={styles.file} />}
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
      <Button type="button" variant="secondary" onClick={upload} loading={pending} loadingLabel="Uploading the photograph">
        {submitLabel}
      </Button>
    </div>
  )
}
