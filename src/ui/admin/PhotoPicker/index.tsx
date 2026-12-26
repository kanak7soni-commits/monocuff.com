'use client'

import Image from 'next/image'
import { useEffect, useId, useRef, useState } from 'react'
import { pickerPhotographsAction } from '@/app/actions/admin/site/photographs'
import type { LibraryPhoto } from '@/lib/site/media'
import { noAnswer } from '@/ui/admin/no-answer'
import { Button } from '@/ui/Button'
import { Drawer } from '@/ui/Drawer'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { stillIn } from '@/ui/still-there'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'
import { toast } from '@/ui/Toast'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import { useSending } from '@/ui/useSending'
import { UploadPhoto } from './UploadPhoto'
import styles from './PhotoPicker.module.css'

export { UploadPhoto, PHOTO_UPLOAD_PATH } from './UploadPhoto'

/** A photograph as documents keep it: its address, its size (uploaded ones) and this use's description. */
export interface PickedPhoto {
  src: string
  width?: number
  height?: number
  alt: string
}

const SOURCES = { library: 'From the library', products: 'Product photographs', upload: 'Upload photograph' } as const

const readPhotographs = (q: string, products: boolean, from: number) =>
  pickerPhotographsAction(q, { products, from }).catch((error: unknown) => noAnswer(error, 'The library could not be loaded. Please try again.'))

export interface PhotoPickerProps {
  /** What the photograph is for: "Photograph", "Phone photograph", "Shop the look photograph". */
  legend: string
  value: PickedPhoto | null
  onChange: (next: PickedPhoto | null) => void
  /** The server's problems: `src` (the photograph) and `alt` (its description). */
  errors?: { src?: string; alt?: string }
  /** Managers and owners can upload in place. */
  canUpload: boolean
  /** May be left without a photograph (Remove photograph is offered). */
  optional?: boolean
  /** Whether to ask for a description (true by default); false where another photograph's description serves this one. */
  described?: boolean
  /** For a form sent as fields: hidden inputs `${name}.src`, `.width`, `.height`; the description is `${name}.alt`. */
  name?: string
}

/**
 * Chooses a photograph for an editor from the library, or uploads one in place, and asks for its
 * description here (each use describes what the reader sees there; the library's description is
 * offered as a start). The panel shows the library, or the products' own photographs, 48 at a time,
 * and searches as staff type; choosing moves focus to the
 * description. Fits inside an editor's form: nothing in the panel is sent with it.
 */
export function PhotoPicker({ legend, value, onChange, errors, canUpload, optional = false, described = true, name }: PhotoPickerProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'library' | 'products' | 'upload'>('library')
  const [q, setQ] = useState('')
  const [photos, setPhotos] = useState<LibraryPhoto[] | null>(null)
  const [total, setTotal] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const [searching, startSearch] = useSending()
  const pickerRef = useRef<HTMLFieldSetElement>(null)
  const altRef = useRef<HTMLTextAreaElement>(null)
  const descriptionNext = useRef(false)
  const focus = useFocusOnceDrawn()

  useEffect(() => {
    if (!open || mode === 'upload') return
    const timer = window.setTimeout(() => {
      startSearch(async () => {
        const answer = await readPhotographs(q, mode === 'products', 0)
        if (answer.ok) {
          setPhotos(answer.photos)
          setTotal(answer.total)
          setProblem(null)
        } else setProblem(answer.message)
      })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [open, mode, q, startSearch])

  function show(source: typeof mode) {
    if (source === mode) return
    // The other list is read afresh; until then nothing of this one is shown under its name.
    if (source !== 'upload') setPhotos(null)
    setMode(source)
  }

  function showMore() {
    startSearch(async () => {
      const answer = await readPhotographs(q, mode === 'products', photos?.length ?? 0)
      if (answer.ok) {
        setPhotos((shown) => [...(shown ?? []), ...answer.photos.filter((photo) => !shown?.some((other) => other.src === photo.src))])
        setTotal(answer.total)
      } else setProblem(answer.message)
    })
  }

  function choose(photo: LibraryPhoto, message?: string) {
    const keepAlt = value && value.src === photo.src ? value.alt : photo.alt
    onChange({ src: photo.src, width: photo.width, height: photo.height, alt: keepAlt })
    setOpen(false)
    toast({ message: `${message ?? `${photo.name} added.`}${described ? ' Check its description below.' : ''}` })
    if (!described) return
    // On to the description, once the panel has closed. An upload takes a while: whoever has closed the panel meanwhile
    // is taken there at once, and stays where they are when that is another field by now.
    if (pickerRef.current?.querySelector('dialog')?.open) descriptionNext.current = true
    else focus(() => (stillIn(pickerRef.current) ? altRef.current : null))
  }

  /** The panel has closed and handed focus back to its button. */
  function panelClosed() {
    if (descriptionNext.current) altRef.current?.focus()
    descriptionNext.current = false
  }

  return (
    <fieldset ref={pickerRef} className={styles.picker}>
      <legend className={styles.legend}>{legend}</legend>
      <div className={styles.current}>
        <div className={styles.thumb}>
          {value?.src ? (
            <Image src={value.src} alt="" width={value.width ?? 160} height={value.height ?? 200} sizes="160px" quality={60} className={styles.thumbImage} />
          ) : (
            <span className={styles.none}>No photograph</span>
          )}
        </div>
        <div className={styles.side}>
          {errors?.src ? (
            <p id={`${id}-src-error`} className={styles.problem} role="alert">
              <Icon name="alert" size={16} /> {errors.src}
            </p>
          ) : null}
          <div className={styles.buttons}>
            <Button type="button" variant="secondary" onClick={() => setOpen(true)} aria-describedby={errors?.src ? `${id}-src-error` : undefined} aria-haspopup="dialog">
              {value?.src ? 'Change photograph' : 'Choose photograph'}
            </Button>
            {optional && value?.src ? (
              <Button type="button" variant="text" onClick={() => onChange(null)}>
                Remove photograph
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      {described && value?.src ? (
        <Field id={`${id}-alt`} label="Description" hint="Describe the photograph for customers who cannot see it: the subject, the colour and the view." error={errors?.alt}>
          {(p) => <Textarea {...p} ref={altRef} name={name ? `${name}.alt` : undefined} value={value.alt} rows={2} maxLength={300} onChange={(e) => onChange({ ...value, alt: e.target.value })} />}
        </Field>
      ) : null}
      {name && value?.src ? (
        <>
          <input type="hidden" name={`${name}.src`} value={value.src} />
          {value.width ? <input type="hidden" name={`${name}.width`} value={value.width} /> : null}
          {value.height ? <input type="hidden" name={`${name}.height`} value={value.height} /> : null}
        </>
      ) : null}

      <Drawer open={open} onClose={() => setOpen(false)} onClosed={panelClosed} title={value?.src ? 'Change photograph' : 'Choose photograph'} subtitle={legend} side="bottom" width={720}>
        <div className={styles.modes} role="group" aria-label="Photograph source">
          {(canUpload ? (['library', 'products', 'upload'] as const) : (['library', 'products'] as const)).map((source) => (
            <button key={source} type="button" className={styles.mode} aria-pressed={mode === source} onClick={() => show(source)}>
              {SOURCES[source]}
            </button>
          ))}
        </div>
        {mode === 'upload' && canUpload ? (
          <UploadPhoto submitLabel="Upload and use" onUploaded={(photo, message) => choose(photo, message)} />
        ) : (
          <>
            <Field id={`${id}-q`} label="Search photographs" hint="By name, description or photographer.">
              {(p) => (
                <TextInput
                  {...p}
                  type="search"
                  value={q}
                  autoComplete="off"
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.preventDefault()
                  }}
                />
              )}
            </Field>
            <p className={styles.count} aria-live="polite">
              {searching && !photos ? 'Searching.' : photos ? (photos.length === 1 ? '1 photograph' : photos.length < total ? `${photos.length} of ${total} photographs` : `${total} photographs`) : ''}
            </p>
            {problem ? (
              <p role="alert" className={styles.problem}>
                {problem}
              </p>
            ) : null}
            <ul className={styles.grid}>
              {(photos ?? []).map((photo) => (
                <li key={photo.src}>
                  <button type="button" className={styles.tile} aria-pressed={value?.src === photo.src} onClick={() => choose(photo)}>
                    <span className={styles.tileFrame}>
                      <Image src={photo.src} alt="" width={photo.width} height={photo.height} sizes="(min-width: 768px) 160px, 44vw" quality={60} className={styles.tileImage} />
                    </span>
                    <span className={styles.tileName}>{photo.name}</span>
                    <span className={styles.tileMeta}>{photo.kind === 'uploaded' ? 'Uploaded' : photo.kind === 'product' ? 'Product photograph' : 'Included with the shop'}</span>
                  </button>
                </li>
              ))}
            </ul>
            {photos && photos.length < total ? (
              <div className={styles.showMore}>
                <Button type="button" variant="secondary" onClick={showMore} loading={searching} loadingLabel="Loading photographs">
                  Show more photographs
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Drawer>
    </fieldset>
  )
}
