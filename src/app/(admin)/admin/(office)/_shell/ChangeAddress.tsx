'use client'

import { useId, useState } from 'react'
import { changeAddressAction, changeCollectionAddressAction, changeProductAddressAction } from '@/app/actions/admin/site/addresses'
import type { ContentSection } from '@/content/types'
import { SECTION_PATHS } from '@/lib/site/content'
import { useUnsavedOnScreen } from '@/ui/admin/DraftBar'
import { FormDialog, type FormDialogFieldsProps } from '@/ui/admin/FormDialog'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from './ChangeAddress.module.css'

/** The kinds named by their address rather than an id: their own screen is at it, so the screen moves with it. */
const BY_ADDRESS = {
  product: { action: changeProductAddressAction, screen: '/admin/products/' },
  collection: { action: changeCollectionAddressAction, screen: '/admin/site/collections/men/' },
} as const

export interface ChangeAddressProps {
  /** What it is the address of; a product and a hand-picked collection are named by their address, everything else by `id`. */
  kind: 'page' | 'story' | 'category' | 'fabric' | keyof typeof BY_ADDRESS
  id?: number
  version: number
  /** The part of the address that stays ("/journal/"), and the part that changes. */
  prefix: string
  slug: string
  /** A help, legal or About page may also move to another of the three. */
  section?: ContentSection
  /** Customers may have had the address: it then keeps sending them to the new one. */
  wasPublished: boolean
}

/** The parts of the site a written page can move between; a campaign page stays one. */
const PAGE_SECTIONS = ['help', 'legal', 'house'] as const

/**
 * "Change address", beside the address of a page, story, category, hand-picked collection, fabric or published product: the
 * links to it in the shop follow, and the old address sends visitors to the new one (Site, Old
 * addresses). The screen is opened anew with it, so it waits until everything typed there is saved.
 * Render it outside the editor's own form.
 */
export function ChangeAddress({ kind, id, version, prefix, slug, section, wasPublished }: ChangeAddressProps) {
  const router = useRouterHere()
  const unsaved = useUnsavedOnScreen()
  const named = kind === 'product' || kind === 'collection' ? BY_ADDRESS[kind] : null
  if (unsaved) return <span className={styles.note}>Save your changes to change the web address.</span>
  return (
    <FormDialog
      title="Change web address"
      confirmLabel="Change address"
      pendingLabel="Changing address"
      trigger={{ label: 'Change address', variant: 'text' }}
      hidden={named ? { [kind]: slug, version: String(version) } : { kind, id: String(id), version: String(version) }}
      action={named?.action ?? changeAddressAction}
      intro={
        <p>
          Menus, pages and buttons that link to {prefix}
          {slug} are updated with it.{wasPublished ? ' Visitors who open the old address, from a search result or a saved link, are sent to the new one.' : ''}
        </p>
      }
      fieldNames={['section', 'slug']}
      onDone={(result) => {
        if (result.message) toast({ message: result.message })
        if (named && 'slug' in result && typeof result.slug === 'string') router.replace(`${named.screen}${result.slug}`)
      }}
    >
      {(props) => <AddressFields {...props} prefix={prefix} slug={slug} section={section} />}
    </FormDialog>
  )
}

function AddressFields({ errors, pending, prefix, slug: current, section: currentSection }: FormDialogFieldsProps & Pick<ChangeAddressProps, 'prefix' | 'slug' | 'section'>) {
  const id = useId()
  const movable = currentSection && currentSection !== 'offers'
  const [section, setSection] = useState(currentSection)
  const [slug, setSlug] = useState(current)
  return (
    <>
      {movable ? (
        <Field id={`${id}section`} label="Page type" error={errors.section}>
          {(p) => (
            <Select {...p} name="section" value={section} disabled={pending} onChange={(e) => setSection(e.target.value as ContentSection)}>
              {PAGE_SECTIONS.map((s) => (
                <option key={s} value={s}>
                  {SECTION_PATHS[s].label} ({SECTION_PATHS[s].prefix}…)
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}
      <Field id={`${id}slug`} label="New web address" hint="Lower-case letters, numbers and hyphens." error={errors.slug}>
        {(p) => (
          <TextInput
            {...p}
            name="slug"
            prefix={movable && section ? SECTION_PATHS[section].prefix : prefix}
            value={slug}
            maxLength={80}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={pending}
            data-autofocus
            onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
          />
        )}
      </Field>
    </>
  )
}
