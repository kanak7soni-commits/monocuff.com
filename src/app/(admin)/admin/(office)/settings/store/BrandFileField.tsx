'use client'

import Image from 'next/image'
import { useId, useState, type ChangeEvent, type ReactNode } from 'react'
import { BRAND_FILE_TYPES, BRAND_UPLOAD_PATH, brandFileProblem, type BrandFileKind } from '@/lib/site/brand-files'
import type { Brand, StoreIcon, StoreLogo } from '@/lib/site/settings'
import { fileFrom, fileText } from '@/lib/site/settings-forms'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Wordmark } from '@/ui/Wordmark'
import { LiveNote, useFormValues, useSetting } from '../_form/SettingsForm'
import styles from './store.module.css'

type UploadAnswer = { ok: true; value: StoreLogo | StoreIcon; note: string | null } | { ok: false; message: string }

const FAILED = 'The file could not be uploaded. Please check your connection and try again.'

/**
 * One of the store's own files (a logo, the icon): how the shop shows it now, a file field that
 * uploads as soon as a file is chosen, and the way back to the drawn one. The shop changes when the
 * settings are saved; until then the preview alone shows it.
 */
export function BrandFileField({ kind, label, hint, restore, preview }: { kind: BrandFileKind; label: string; hint: ReactNode; restore: string; preview: ReactNode }) {
  const id = useId()
  const field = useSetting(kind)
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file || pending) return
    setNote(null)
    const refused = brandFileProblem(file)
    if (refused) {
      setProblem(refused)
      input.value = ''
      return
    }
    setPending(true)
    setProblem(null)
    const data = new FormData()
    data.set('kind', kind)
    data.set('file', file)
    try {
      const response = await fetch(BRAND_UPLOAD_PATH, { method: 'POST', body: data, credentials: 'same-origin' })
      const answer = (await response.json()) as UploadAnswer
      if (answer.ok) {
        field.set(fileText(answer.value))
        setNote(['Uploaded. Save your changes to show it in the shop.', answer.note].filter(Boolean).join(' '))
      } else setProblem(answer.message)
    } catch {
      setProblem(FAILED)
    } finally {
      setPending(false)
      input.value = ''
    }
  }

  const saved = Object.entries(field.errors).find(([path]) => path === kind || path.startsWith(`${kind}.`))?.[1]
  return (
    <div className={styles.file}>
      {preview}
      <Field id={`${id}-file`} label={label} hint={hint} error={problem ?? saved} optional>
        {(control) => <input {...control} type="file" accept={BRAND_FILE_TYPES.join(',')} onChange={upload} aria-busy={pending || undefined} className={styles.input} />}
      </Field>
      <input type="hidden" name={kind} value={field.value} />
      <LiveNote>{pending ? 'Uploading the file.' : note}</LiveNote>
      {field.value ? (
        <div>
          <Button
            type="button"
            variant="text"
            onClick={() => {
              field.set('')
              setProblem(null)
              setNote('Save your changes to show it in the shop.')
            }}
          >
            {restore}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/** The store's name, wordmark and logos as the form holds them now. */
function useBrandBeingEdited(): Brand {
  const values = useFormValues()
  return {
    name: values.name?.trim() || 'Store name',
    wordmark: values.wordmark?.trim() || 'Wordmark',
    logo: fileFrom(values.logo ?? '') as StoreLogo | null,
    logoDark: fileFrom(values.logoDark ?? '') as StoreLogo | null,
  }
}

/** The wordmark as the shop's header sets it on a computer and on a phone, from what is typed. */
export function WordmarkPreview() {
  const brand = { ...useBrandBeingEdited(), logo: null }
  return (
    <div className={styles.wordmarks}>
      <figure className={styles.wordmark}>
        <div className={styles.ground}>
          <Wordmark brand={brand} named />
        </div>
        <figcaption className={styles.caption}>On computers</figcaption>
      </figure>
      <figure className={styles.wordmark}>
        <div className={`${styles.ground} ${styles.phone}`}>
          <Wordmark brand={brand} named />
        </div>
        <figcaption className={styles.caption}>On phones</figcaption>
      </figure>
    </div>
  )
}

/** The logo at the header's size on the ground it is for: the page's, or the footer's green. */
export function LogoPreview({ ground }: { ground: 'light' | 'dark' }) {
  const brand = useBrandBeingEdited()
  return (
    <div className={ground === 'dark' ? `inverse ${styles.ground} ${styles.dark}` : styles.ground}>
      <Wordmark brand={brand} ground={ground} named />
    </div>
  )
}

/** The icon in a browser tab beside the store's name, and at the size of a home screen's. */
export function IconPreview() {
  const { name } = useBrandBeingEdited()
  const icon = fileFrom(useFormValues().icon ?? '') as StoreIcon | null
  return (
    <div className={`${styles.ground} ${styles.icons}`}>
      <span className={styles.tab}>
        <Image src={icon?.src ?? '/images/brand/icon-512.png'} alt="" width={16} height={16} quality={90} />
        <span className={styles.tabName}>{name}</span>
      </span>
      <Image src={icon?.src ?? '/images/brand/icon-512.png'} alt={icon ? 'The store’s icon' : 'The standard icon'} width={64} height={64} quality={90} />
    </div>
  )
}
