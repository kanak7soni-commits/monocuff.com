'use client'

import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useState } from 'react'
import { moveImageAction, removeImageAction, updateImageAction } from '@/app/actions/admin/products'
import { IMAGE_MAX_BYTES, IMAGE_MIN_WIDTH, IMAGE_ROLE_LABELS, IMAGE_ROLE_NAMES, IMAGE_ROLES, IMAGE_TYPES, type ImageRole } from '@/lib/admin-products'
import type { AdminResult } from '@/lib/admin-result'
import { galleryForColour } from '@/lib/product-page'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { MoveButtons } from './ProductParts'
import styles from './product.module.css'

export interface PhotographItem {
  id: number
  src: string
  width: number
  height: number
  alt: string
  caption: string | null
  role: ImageRole
  colourId: number | null
}

export interface PhotographsProps {
  slug: string
  productName: string
  images: PhotographItem[]
  colours: { id: number; name: string }[]
  editable: boolean
  /** Published: its last main photograph cannot be removed or changed without choosing another. */
  inShop: boolean
}

const ALT_HINT = 'Describes the photograph for customers using a screen reader, for example: The Oxford Shirt in sky, laid flat, seen from the front.'
const CAPTION_HINT = 'Shown under the photograph on the product page.'

/**
 * A product's photographs in the order the shop shows them: what each is for, its colour, the
 * words customers read, Earlier and Later, Edit and Remove; then the upload form.
 */
export function Photographs({ slug, productName, images, colours, editable, inShop }: PhotographsProps) {
  const hasMain = images.some((i) => i.role === 'main')
  const without = images.length ? coloursWithoutPhotographs(images, colours) : []
  return (
    <div className={styles.photos}>
      {without.length ? (
        <ul className={styles.photoNotes} aria-label="Colours without photographs">
          {without.map(({ colour, shows }) => (
            <li key={colour}>
              {colour} has no photographs. {shows ? `Customers who choose it see ${shows}, with the words “Shown in ${shows}.”` : 'Customers who choose it see the photographs for all colours.'}
            </li>
          ))}
        </ul>
      ) : null}
      {images.length ? (
        <ol className={styles.photoGrid} aria-label={`Photographs of ${productName}`}>
          {images.map((image, index) => (
            <PhotographCard
              key={image.id}
              slug={slug}
              image={image}
              position={index + 1}
              count={images.length}
              colours={colours}
              editable={editable}
              // Each colour has its own main photograph; only the product's last one is kept while it is in the shop.
              lockedMain={inShop && image.role === 'main' && !images.some((other) => other.id !== image.id && other.role === 'main')}
            />
          ))}
        </ol>
      ) : (
        <p className={styles.muted}>No photographs yet.</p>
      )}
      {editable ? <UploadForm slug={slug} colours={colours} hasMain={hasMain} /> : null}
    </div>
  )
}

/** The colours with no photograph of their own, and the colour the product page shows in their place (as galleryForColour chooses it). */
function coloursWithoutPhotographs(images: PhotographItem[], colours: { id: number; name: string }[]): { colour: string; shows: string | null }[] {
  if (colours.length < 2) return []
  const order = colours.map((c) => c.id)
  return colours
    .filter((c) => !images.some((i) => i.colourId === c.id && i.role !== 'flat'))
    .map((c) => {
      const { shownColourId } = galleryForColour(images, c.id, order)
      return { colour: c.name, shows: colours.find((other) => other.id === shownColourId)?.name ?? null }
    })
}

function colourName(colours: { id: number; name: string }[], id: number | null) {
  return id == null ? 'All colours' : (colours.find((c) => c.id === id)?.name ?? 'All colours')
}

function PhotographCard({
  slug,
  image,
  position,
  count,
  colours,
  editable,
  lockedMain,
}: {
  slug: string
  image: PhotographItem
  position: number
  count: number
  colours: { id: number; name: string }[]
  editable: boolean
  lockedMain: boolean
}) {
  const [editing, setEditing] = useState(false)
  const name = `photograph ${position}`
  return (
    <li className={styles.photo}>
      <div className={styles.photoFrame}>
        <Image src={image.src} alt={image.alt} width={image.width} height={image.height} sizes="(min-width: 768px) 180px, 45vw" className={styles.photoImage} />
      </div>
      <p className={styles.photoMeta}>
        <span>
          <span className="num">{position}</span> of <span className="num">{count}</span>
        </span>
        <strong>{IMAGE_ROLE_NAMES[image.role]}</strong>
        <span className={styles.muted}>{colourName(colours, image.colourId)}</span>
      </p>
      {editing ? (
        <ImageForm slug={slug} image={image} colours={colours} onDone={() => setEditing(false)} />
      ) : (
        <>
          <p className={styles.photoAlt}>{image.alt}</p>
          {image.caption ? <p className={styles.photoCaption}>{image.caption}</p> : null}
          {editable ? (
            <div className={styles.photoActions}>
              <Button variant="text" onClick={() => setEditing(true)}>
                Edit<span className="visually-hidden"> {name}</span>
              </Button>
              <MoveButtons action={moveImageAction} fields={{ product: slug, imageId: String(image.id) }} label={name} first={position === 1} last={position === count} horizontal />
              {lockedMain ? null : (
                <ConfirmDialog
                  trigger={{ label: 'Remove', variant: 'text', hiddenText: ` ${name}` }}
                  title={`Remove ${name}?`}
                  confirmLabel={`Remove ${name}`}
                  pendingLabel="Removing the photograph"
                  hidden={{ product: slug, imageId: String(image.id) }}
                  action={removeImageAction}
                >
                  <p>It will no longer appear on the product page{image.role === 'main' ? ' or product cards' : ''}. Past orders keep it.</p>
                </ConfirmDialog>
              )}
            </div>
          ) : null}
        </>
      )}
    </li>
  )
}

function RoleAndColour({ id, role, colourId, colours, errors, disabled }: { id: string; role: ImageRole; colourId: number | null; colours: { id: number; name: string }[]; errors: Record<string, string>; disabled: boolean }) {
  return (
    <>
      <Field id={`${id}-role`} label="Used as" error={errors.role}>
        {(field) => (
          <Select {...field} name="role" defaultValue={role} disabled={disabled}>
            {IMAGE_ROLES.map((r) => (
              <option key={r} value={r}>
                {IMAGE_ROLE_LABELS[r]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {colours.length > 1 ? (
        <Field id={`${id}-colour`} label="Colour" hint="Shown when a customer chooses this colour." error={errors.colourId}>
          {(field) => (
            <Select {...field} name="colourId" defaultValue={colourId == null ? '' : String(colourId)} disabled={disabled}>
              <option value="">All colours</option>
              {colours.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : (
        <input type="hidden" name="colourId" value={colourId == null ? '' : String(colourId)} />
      )}
    </>
  )
}

function ImageForm({ slug, image, colours, onDone }: { slug: string; image: PhotographItem; colours: { id: number; name: string }[]; onDone: () => void }) {
  const id = useId()
  const form = useAdminForm(updateImageAction, {
    onSuccess: (result) => {
      if (result.message) toast({ message: result.message })
      onDone()
    },
  })
  return (
    <form onSubmit={form.onSubmit} noValidate className={styles.stack} aria-label="Photograph details">
      <input type="hidden" name="product" value={slug} />
      <input type="hidden" name="imageId" value={image.id} />
      <RoleAndColour id={id} role={image.role} colourId={image.colourId} colours={colours} errors={form.errors} disabled={form.pending} />
      <Field id={`${id}-alt`} label="Description" hint={ALT_HINT} error={form.errors.alt}>
        {(field) => <Textarea {...field} name="alt" defaultValue={image.alt} maxLength={300} rows={3} disabled={form.pending} />}
      </Field>
      <Field id={`${id}-caption`} label="Caption" optional hint={CAPTION_HINT} error={form.errors.caption}>
        {(field) => <TextInput {...field} name="caption" defaultValue={image.caption ?? ''} maxLength={200} autoComplete="off" disabled={form.pending} />}
      </Field>
      <FormAlert form={form} />
      <span className={styles.formButtons}>
        <Button type="submit" variant="secondary" loading={form.pending} loadingLabel="Saving the changes">
          Save changes
        </Button>
        <Button variant="text" onClick={onDone}>
          Cancel
        </Button>
      </span>
    </form>
  )
}

/** Sends the upload form to the route handler (a photograph is larger than a Server Action takes). */
function uploadTo(slug: string) {
  return async (_previous: AdminResult | null, data: FormData): Promise<AdminResult> => {
    const response = await fetch(`/admin/products/${encodeURIComponent(slug)}/photographs`, { method: 'POST', body: data, credentials: 'same-origin' })
    try {
      return (await response.json()) as AdminResult
    } catch {
      return response.status === 413
        ? { ok: false, message: 'Please check the photograph.', fieldErrors: { file: 'The file is larger than 15 MB. Please upload a smaller photograph.' } }
        : { ok: false, message: 'The photograph could not be uploaded. Please try again.' }
    }
  }
}

/** A file's size as people read it: "4.2 MB", "380 KB". */
function megabytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('en-IN')} KB`
  return `${(bytes / (1024 * 1024)).toLocaleString('en-IN', { maximumFractionDigits: 1 })} MB`
}

function UploadForm({ slug, colours, hasMain }: { slug: string; colours: { id: number; name: string }[]; hasMain: boolean }) {
  const id = useId()
  const router = useRouter()
  // `shown` once the browser has drawn the file: a file it cannot read (a HEIC from a phone) shows its name only.
  const [preview, setPreview] = useState<{ url: string; name: string; size: number; width?: number; height?: number; shown?: boolean } | null>(null)
  const [fileProblem, setFileProblem] = useState<string | null>(null)
  const [generation, setGeneration] = useState(0)
  // The upload answered before another file was chosen: its problem with the file no longer applies.
  const [answeredBefore, setAnsweredBefore] = useState<AdminResult | null>(null)
  const form = useAdminForm(uploadTo(slug), {
    resetOnSuccess: true,
    onSuccess: (result) => {
      if (result.message) toast({ message: result.message })
      setPreview(null)
      setGeneration((n) => n + 1)
      router.refresh()
    },
  })

  // The preview's object URL is let go when it is replaced or the form goes.
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview.url) : undefined), [preview])

  function choose(file: File | undefined) {
    setFileProblem(null)
    setAnsweredBefore(form.result)
    if (!file) {
      setPreview(null)
      return
    }
    if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) setFileProblem('Choose a JPEG, PNG or WebP photograph.')
    else if (file.size > IMAGE_MAX_BYTES) setFileProblem(`The file is ${megabytes(file.size)}. Please choose a photograph of 15 MB or less.`)
    const url = URL.createObjectURL(file)
    setPreview({ url, name: file.name, size: file.size })
    const probe = new window.Image()
    probe.onload = () => {
      setPreview((current) => (current?.url === url ? { ...current, width: probe.naturalWidth, height: probe.naturalHeight, shown: true } : current))
      if (probe.naturalWidth < IMAGE_MIN_WIDTH) {
        setFileProblem(`The photograph is ${probe.naturalWidth.toLocaleString('en-IN')} pixels wide. Please upload one at least ${IMAGE_MIN_WIDTH.toLocaleString('en-IN')} pixels wide.`)
      }
    }
    // A file the browser cannot show is not a photograph the shop can use either.
    probe.onerror = () => setFileProblem((current) => current ?? 'The file could not be read. Choose a JPEG, PNG or WebP photograph.')
    probe.src = url
  }

  const fileError = (form.result !== answeredBefore ? form.errors.file : undefined) ?? fileProblem ?? undefined
  return (
    <form
      onSubmit={(event) => {
        if (fileProblem) {
          event.preventDefault()
          event.currentTarget.querySelector<HTMLInputElement>('input[type="file"]')?.focus()
          return
        }
        form.onSubmit(event)
      }}
      noValidate
      className={styles.upload}
      aria-labelledby={`${id}-heading`}
      encType="multipart/form-data"
    >
      <h3 id={`${id}-heading`} className={styles.subheading}>
        Upload photograph
      </h3>
      {!hasMain ? <p className={styles.preview}>Add a main photograph to publish this product. It appears on product cards and first on the product page.</p> : null}
      <Field
        id={`${id}-file`}
        label="Photograph"
        hint={`JPEG, PNG or WebP, up to 15 MB and at least ${IMAGE_MIN_WIDTH.toLocaleString('en-IN')} pixels wide.`}
        error={fileError}
      >
        {(field) => (
          <input
            key={generation}
            {...field}
            type="file"
            name="file"
            accept={IMAGE_TYPES.join(',')}
            className={styles.file}
            onChange={(e) => choose(e.currentTarget.files?.[0])}
            disabled={form.pending}
          />
        )}
      </Field>
      {preview ? (
        <div className={styles.uploadPreview}>
          {/* A local preview of the file chosen, before it is uploaded: next/image cannot optimise a blob. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {preview.shown ? <img src={preview.url} alt="" className={styles.uploadPreviewImage} /> : null}
          <p className={styles.muted}>
            {preview.name}, {megabytes(preview.size)}
            {preview.width ? (
              <>
                , {preview.width.toLocaleString('en-IN')} by {preview.height?.toLocaleString('en-IN')} pixels
              </>
            ) : null}
          </p>
        </div>
      ) : null}
      <RoleAndColour id={id} role={hasMain ? 'gallery' : 'main'} colourId={null} colours={colours} errors={form.errors} disabled={form.pending} key={`${generation}-${hasMain}`} />
      <Field id={`${id}-alt`} label="Description" hint={ALT_HINT} error={form.errors.alt}>
        {(field) => <Textarea {...field} name="alt" maxLength={300} rows={3} disabled={form.pending} />}
      </Field>
      <Field id={`${id}-caption`} label="Caption" optional hint={CAPTION_HINT} error={form.errors.caption}>
        {(field) => <TextInput {...field} name="caption" maxLength={200} autoComplete="off" disabled={form.pending} />}
      </Field>
      <FormAlert form={form} />
      <div>
        <Button type="submit" variant="secondary" loading={form.pending} loadingLabel="Uploading the photograph">
          Upload photograph
        </Button>
      </div>
    </form>
  )
}
