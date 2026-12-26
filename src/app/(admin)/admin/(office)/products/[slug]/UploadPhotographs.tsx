'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { countLabel } from '@/lib/admin-format'
import { altTextProblem, IMAGE_MIN_WIDTH, IMAGE_ROLE_LABELS, IMAGE_ROLES, type ImageRole } from '@/lib/admin-products'
import { refused } from '@/lib/admin-result'
import { FORM_KEY, newFormKey } from '@/lib/form-key'
import { fileSize, PHOTO_ACCEPT, preparePhotograph, sendPhotograph } from '@/lib/photo-file'
import { LeaveGuard } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { useLateRefusal } from '@/ui/admin/useLateRefusal'
import { useRefresh } from '@/ui/admin/useRefresh'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import type { PhotographItem } from './Photographs'
import styles from './product.module.css'

export const ALT_HINT = 'Describes the photograph for customers who cannot see it, for example: The Oxford Shirt in sky, laid flat, seen from the front.'
export const CAPTION_HINT = 'Shown under the photograph on the product page.'

/** Where a product's photographs are sent (a photograph is larger than a Server Action takes). */
export const uploadAddress = (slug: string) => `/admin/products/${encodeURIComponent(slug)}/photographs`

/** A photograph chosen and made ready, with what it needs before it is sent. */
interface Chosen {
  key: number
  /** Sent with it: after a lost connection it is sent again, and added once. */
  formKey: string
  file: File
  url: string
  name: string
  width: number
  height: number
  /** Null until chosen: the first is the main photograph while the colour has none. */
  role: ImageRole | null
  alt: string
  caption: string
  errors: Record<string, string>
}

/**
 * Uploads photographs, one or several at once, all of one colour. Each is reduced in the browser
 * (src/lib/photo-file.ts) and shown with its use, description and caption to fill in; they are sent
 * one after another in the order chosen, and any that could not be sent stays with the reason. That
 * takes a while: whoever has gone on to another part of the product by then is told in a message.
 */
export function UploadPhotographs({ slug, colours, images }: { slug: string; colours: { id: number; name: string }[]; images: readonly PhotographItem[] }) {
  const id = useId()
  const refresh = useRefresh()
  const late = useLateRefusal()
  const box = useRef<HTMLFormElement>(null)
  const nextKey = useRef(0)
  const [chosen, setChosen] = useState<Chosen[]>([])
  const [rejected, setRejected] = useState<{ name: string; message: string }[]>([])
  // The first colour still without photographs, until another is chosen.
  const [picked, setPicked] = useState<string | null>(null)
  const without = colours.length > 1 ? colours.find((c) => !images.some((i) => i.colourId === c.id && i.role !== 'flat')) : undefined
  const colourId = picked ?? (without ? String(without.id) : '')
  const [working, setWorking] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  // The previews' object addresses are let go with the form.
  const urls = useRef(new Set<string>())
  useEffect(() => {
    const held = urls.current
    return () => held.forEach((url) => URL.revokeObjectURL(url))
  }, [])

  const hasMain = images.some((i) => i.role === 'main' && (!colourId || i.colourId === Number(colourId)))
  const roleOf = (item: Chosen, index: number): ImageRole => item.role ?? (index === 0 && !hasMain ? 'main' : 'gallery')

  async function choose(files: FileList | null) {
    const list = [...(files ?? [])]
    if (!list.length) return
    setProblem(null)
    setRejected([])
    const refused: { name: string; message: string }[] = []
    for (const [index, file] of list.entries()) {
      setWorking(list.length === 1 ? 'Preparing the photograph' : `Preparing photograph ${index + 1} of ${list.length}`)
      const prepared = await preparePhotograph(file)
      if (!prepared.ok) {
        refused.push({ name: file.name, message: prepared.message })
        continue
      }
      const url = URL.createObjectURL(prepared.file)
      urls.current.add(url)
      const item: Chosen = { key: nextKey.current++, formKey: newFormKey(), file: prepared.file, url, name: file.name, width: prepared.width, height: prepared.height, role: null, alt: '', caption: '', errors: {} }
      setChosen((all) => [...all, item])
    }
    setRejected(refused)
    setWorking(null)
  }

  const change = (key: number, fields: Partial<Chosen>) => setChosen((all) => all.map((item) => (item.key === key ? { ...item, ...fields } : item)))

  function drop(item: Chosen) {
    URL.revokeObjectURL(item.url)
    urls.current.delete(item.url)
    setChosen((all) => all.filter((other) => other.key !== item.key))
  }

  /** Focus moves to the first field with a problem. */
  const showProblems = () => window.setTimeout(() => box.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0)

  async function upload() {
    if (working) return
    setProblem(null)
    const checked = chosen.map((item): Chosen => {
      const alt = altTextProblem(item.alt)
      return { ...item, errors: alt ? { alt } : {} }
    })
    setChosen(checked)
    if (!checked.length) {
      setProblem('Choose a photograph to upload.')
      return
    }
    if (checked.some((item) => item.errors.alt)) return showProblems()
    const from = late.madeOn(box.current)
    let sent = 0
    let failed = 0
    let addedBefore = false
    for (const [index, item] of checked.entries()) {
      setWorking(checked.length === 1 ? 'Uploading the photograph' : `Uploading photograph ${index + 1} of ${checked.length}`)
      const data = new FormData()
      data.set(FORM_KEY, item.formKey)
      data.set('role', roleOf(item, index))
      data.set('colourId', colourId)
      data.set('alt', item.alt)
      data.set('caption', item.caption)
      data.set('file', item.file)
      const result = await sendPhotograph(uploadAddress(slug), data)
      if (result.ok) {
        sent++
        drop(item)
      } else {
        failed++
        if (result.conflict) addedBefore = true
        const errors = result.fieldErrors ?? {}
        change(item.key, { role: roleOf(item, index), errors: Object.keys(errors).length ? errors : { file: result.message } })
      }
    }
    setWorking(null)
    if (sent) toast({ message: sent === 1 ? 'Photograph uploaded.' : `${sent} photographs uploaded.` })
    // Asked for, not awaited: without a connection, what has not been sent yet stays on the page.
    if (sent || addedBefore) void refresh()
    if (failed && !late.tell(refused(`${countLabel(failed, 'photograph was', 'photographs were')} not uploaded. Please check the details marked.`), from)) showProblems()
  }

  return (
    <>
      <OfficeForm
        ref={box}
        onSubmit={(event) => {
          event.preventDefault()
          void upload()
        }}
        noValidate
        className={styles.upload}
        aria-labelledby={`${id}-heading`}
        aria-busy={working ? true : undefined}
      >
        <h3 id={`${id}-heading`} className={styles.subheading}>
          Upload photographs
        </h3>
        {images.some((i) => i.role === 'main') ? null : <p className={styles.preview}>Add a main photograph to publish this product. It appears on product cards and first on the product page.</p>}
        {colours.length > 1 ? (
          <Field id={`${id}-colour`} label="Colour" hint="Applies to all the photographs in this upload. They are shown when a customer chooses this colour.">
            {(field) => (
              <Select {...field} value={colourId} onChange={(event) => setPicked(event.currentTarget.value)} disabled={Boolean(working)}>
                <option value="">All colours</option>
                {colours.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}
        <Field
          id={`${id}-files`}
          label="Photographs"
          hint={`JPEG, PNG or WebP, at least ${IMAGE_MIN_WIDTH.toLocaleString('en-IN')} pixels wide. You can choose several at once. Large photographs are resized automatically.`}
          error={problem ?? undefined}
        >
          {(field) => (
            <input
              {...field}
              type="file"
              multiple
              accept={PHOTO_ACCEPT}
              className={styles.file}
              onChange={(event) => {
                const input = event.currentTarget
                void choose(input.files).then(() => {
                  input.value = ''
                })
              }}
              disabled={Boolean(working)}
            />
          )}
        </Field>
        {rejected.length ? (
          <ul role="alert" className={styles.rejected}>
            {rejected.map((file, index) => (
              <li key={index}>
                {file.name}: {file.message}
              </li>
            ))}
          </ul>
        ) : null}
        {chosen.length ? (
          <ol className={styles.chosen} aria-label="Photographs to upload">
            {chosen.map((item, index) => (
              <li key={item.key}>
                <div role="group" aria-label={item.name} className={styles.toUpload}>
                  <div className={styles.uploadPreview}>
                    {/* A local preview of the file chosen, before it is uploaded: next/image cannot optimise a blob. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={item.url} alt="" className={styles.uploadPreviewImage} />
                    <p className={styles.muted}>
                      {item.name}, {fileSize(item.file.size)}, {item.width.toLocaleString('en-IN')} by {item.height.toLocaleString('en-IN')} pixels
                    </p>
                    <Button variant="text" onClick={() => drop(item)} disabled={Boolean(working)}>
                      Remove<span className="visually-hidden"> {item.name}</span>
                    </Button>
                  </div>
                  {item.errors.file || item.errors.colourId ? (
                    <p role="alert" className={styles.photoProblem}>
                      {item.errors.file ?? item.errors.colourId}
                    </p>
                  ) : null}
                  <Field id={`${id}-role-${item.key}`} label="Used as" error={item.errors.role}>
                    {(field) => (
                      <Select {...field} value={roleOf(item, index)} onChange={(event) => change(item.key, { role: event.currentTarget.value as ImageRole })} disabled={Boolean(working)}>
                        {IMAGE_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {IMAGE_ROLE_LABELS[r]}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field id={`${id}-alt-${item.key}`} label="Description" hint={index === 0 ? ALT_HINT : undefined} error={item.errors.alt}>
                    {(field) => (
                      <Textarea {...field} value={item.alt} onChange={(event) => change(item.key, { alt: event.currentTarget.value, errors: {} })} maxLength={300} rows={2} disabled={Boolean(working)} />
                    )}
                  </Field>
                  <Field id={`${id}-caption-${item.key}`} label="Caption" optional hint={index === 0 ? CAPTION_HINT : undefined} error={item.errors.caption}>
                    {(field) => <TextInput {...field} value={item.caption} onChange={(event) => change(item.key, { caption: event.currentTarget.value })} maxLength={200} autoComplete="off" disabled={Boolean(working)} />}
                  </Field>
                </div>
              </li>
            ))}
          </ol>
        ) : null}
        <div className={styles.formButtons}>
          <Button type="submit" variant="secondary" loading={Boolean(working)} loadingLabel={working ?? undefined}>
            {chosen.length > 1 ? `Upload ${chosen.length} photographs` : 'Upload photograph'}
          </Button>
          {/* The step in hand, for screen readers too. */}
          <span role="status" className={styles.muted}>
            {working}
          </span>
        </div>
      </OfficeForm>
      <LeaveGuard active={chosen.length > 0} />
    </>
  )
}
