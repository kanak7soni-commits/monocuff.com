'use client'

import Image from 'next/image'
import { useId, useRef, useState } from 'react'
import { moveImageAction, removeImageAction, updateImageAction } from '@/app/actions/admin/products'
import { asSeen, IMAGE_ROLE_LABELS, IMAGE_ROLE_NAMES, IMAGE_ROLES, type ImageRole } from '@/lib/admin-products'
import { cropStyle } from '@/lib/images'
import { PHOTO_ACCEPT, preparePhotograph, sendPhotograph } from '@/lib/photo-file'
import { galleryForColour } from '@/lib/product-photos'
import { useAdminForm } from '@/ui/admin/AdminForm'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { CropPicker } from '@/ui/admin/CropPicker'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { useRefresh } from '@/ui/admin/useRefresh'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { inSentence } from '@/ui/ShopTheLook/words'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { ALT_HINT, CAPTION_HINT, UploadPhotographs, uploadAddress } from './UploadPhotographs'
import { MoveButtons, Refused, useFormInPlace } from './ProductParts'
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
  /** The point kept in view in the shop's 4 : 5 frame ("50% 20%"); null is the centre. */
  position: string | null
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

/**
 * A product's photographs in the order the shop shows them: what each is for, its colour, the
 * words customers read, Earlier and Later, Edit, Replace and Remove; then the upload form.
 */
export function Photographs({ slug, productName, images, colours, editable, inShop }: PhotographsProps) {
  const without = images.length ? coloursWithoutPhotographs(images, colours) : []
  return (
    <div className={styles.photos}>
      {without.length ? (
        <ul className={styles.photoNotes} aria-label="Colours without photographs">
          {without.map(({ colour, shows }) => (
            <li key={colour}>
              {colour} has no photographs. {shows ? `Customers who choose it see the photographs of ${shows}, with the words “Shown in ${shows}.”` : 'Customers who choose it see the photographs for all colours.'}
            </li>
          ))}
        </ul>
      ) : null}
      {images.length ? (
        <ol className={styles.photoGrid} aria-label={`Photographs of ${inSentence(productName)}`}>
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
      {editable ? <UploadPhotographs slug={slug} colours={colours} images={images} /> : null}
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
  const { editing, openerRef, edit, done } = useFormInPlace()
  const name = `photograph ${position}`
  return (
    <li className={editing ? `${styles.photo} ${styles.editing}` : styles.photo}>
      <div className={styles.photoFrame}>
        <Image src={image.src} alt={image.alt} width={image.width} height={image.height} sizes="(min-width: 768px) 180px, 45vw" className={image.position ? `${styles.photoImage} ${styles.cropped}` : styles.photoImage} style={cropStyle(image)} />
      </div>
      <p className={styles.photoMeta}>
        <span>
          <span className="num">{position}</span> of <span className="num">{count}</span>
        </span>
        <strong>{IMAGE_ROLE_NAMES[image.role]}</strong>
        <span className={styles.muted}>{colourName(colours, image.colourId)}</span>
      </p>
      {editing ? (
        <ImageForm slug={slug} image={image} place={position} count={count} colours={colours} onDone={done} />
      ) : (
        <>
          <p className={styles.photoAlt}>{image.alt}</p>
          {image.caption ? <p className={styles.photoCaption}>{image.caption}</p> : null}
          {editable ? (
            <div className={styles.photoActions}>
              <Button ref={openerRef} variant="text" onClick={edit}>
                Edit<span className="visually-hidden"> {name}</span>
              </Button>
              <ReplaceFile slug={slug} imageId={image.id} name={name} />
              <MoveButtons action={moveImageAction} fields={{ product: slug, imageId: String(image.id) }} label={name} first={position === 1} last={position === count} horizontal />
              {lockedMain ? null : (
                <ConfirmDialog
                  trigger={{ label: 'Remove', variant: 'text', hiddenText: ` ${name}` }}
                  title={`Remove ${name}?`}
                  confirmLabel={`Remove ${name}`}
                  pendingLabel="Removing photograph"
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

/** Replace: chooses another file for a photograph, which keeps its words, use, colour and place. */
function ReplaceFile({ slug, imageId, name }: { slug: string; imageId: number; name: string }) {
  const refresh = useRefresh()
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function replace(file: File | undefined) {
    if (!file || pending) return
    setPending(true)
    setProblem(null)
    const prepared = await preparePhotograph(file)
    if (prepared.ok) {
      const data = new FormData()
      data.set('replaces', String(imageId))
      data.set('file', prepared.file)
      const result = await sendPhotograph(uploadAddress(slug), data)
      if (result.ok) {
        toast({ message: result.message ?? 'Photograph replaced.' })
        void refresh()
      } else setProblem(result.message)
    } else setProblem(prepared.message)
    if (input.current) input.current.value = ''
    setPending(false)
  }

  return (
    <>
      <input ref={input} type="file" accept={PHOTO_ACCEPT} hidden aria-label={`New file for ${name}`} onChange={(event) => replace(event.currentTarget.files?.[0])} />
      <Button variant="text" onClick={() => (pending ? undefined : input.current?.click())} aria-disabled={pending || undefined} aria-busy={pending || undefined}>
        {pending ? 'Replacing' : 'Replace'}
        <span className="visually-hidden"> {name}</span>
      </Button>
      {problem ? (
        <p role="alert" className={styles.photoProblem}>
          {problem}
        </p>
      ) : null}
    </>
  )
}

function RoleAndColour({ id, role, colourId, colours, errors, disabled, focused = false }: { id: string; role: ImageRole; colourId: number | null; colours: { id: number; name: string }[]; errors: Record<string, string>; disabled: boolean; /** The keyboard is taken to it as the form opens. */ focused?: boolean }) {
  return (
    <>
      <Field id={`${id}-role`} label="Used as" error={errors.role}>
        {(field) => (
          <Select {...field} name="role" defaultValue={role} disabled={disabled} autoFocus={focused}>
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

/** The shop's frame for a photograph: product cards, the bag and the product page. */
const SHOP_FRAMES = [{ label: 'In the shop', aspect: 4 / 5 }]

function ImageForm({ slug, image, place, count, colours, onDone }: { slug: string; image: PhotographItem; place: number; count: number; colours: { id: number; name: string }[]; onDone: () => void }) {
  const id = useId()
  const [position, setPosition] = useState(image.position ?? '50% 50%')
  // Until another place is chosen, the one the photograph has: Move photograph 3 earlier moves this one too.
  const [chosenPlace, setChosenPlace] = useState<string | null>(null)
  // What the photograph's details were when the form was opened: a change someone else has saved since is not written over.
  const [opened] = useState(asSeen(image.role, image.colourId, image.alt, image.caption, image.position))
  const form = useAdminForm(updateImageAction, {
    onSuccess: (result) => {
      if (result.message) toast({ message: result.message })
      onDone()
    },
  })
  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.stack} aria-label="Photograph details">
      <input type="hidden" name="product" value={slug} />
      <input type="hidden" name="imageId" value={image.id} />
      <input type="hidden" name="seen" value={opened} />
      <input type="hidden" name="seenPlace" value={place} />
      <RoleAndColour id={id} role={image.role} colourId={image.colourId} colours={colours} errors={form.errors} disabled={form.pending} focused />
      <Field id={`${id}-alt`} label="Description" hint={ALT_HINT} error={form.errors.alt}>
        {(field) => <Textarea {...field} name="alt" defaultValue={image.alt} maxLength={300} rows={3} disabled={form.pending} />}
      </Field>
      <Field id={`${id}-caption`} label="Caption" optional hint={CAPTION_HINT} error={form.errors.caption}>
        {(field) => <TextInput {...field} name="caption" defaultValue={image.caption ?? ''} maxLength={200} autoComplete="off" disabled={form.pending} />}
      </Field>
      {count > 1 ? (
        <Field id={`${id}-place`} label="Position on the product page" error={form.errors.place}>
          {(field) => (
            <Select {...field} name="place" value={chosenPlace ?? String(place)} onChange={(event) => setChosenPlace(event.currentTarget.value)} disabled={form.pending}>
              {Array.from({ length: count }, (_, index) => (
                <option key={index} value={index + 1}>
                  {index + 1} of {count}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}
      {/* A technical drawing is shown whole. */}
      {image.role === 'flat' ? null : (
        <>
          <input type="hidden" name="position" value={position} />
          <CropPicker legend="Position in the frame" photo={image} value={position} onChange={setPosition} frames={SHOP_FRAMES} error={form.errors.position} />
        </>
      )}
      <Refused form={form} />
      <span className={styles.formButtons}>
        <Button type="submit" variant="secondary" loading={form.pending} loadingLabel="Saving changes">
          Save changes
        </Button>
        <Button variant="text" onClick={onDone}>
          Cancel
        </Button>
      </span>
    </OfficeForm>
  )
}
