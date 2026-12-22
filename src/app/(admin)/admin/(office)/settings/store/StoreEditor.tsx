'use client'

import { storeToForm, type FlatForm } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import { LiveNote, Section, SettingField, SettingsForm, useFormValues, type StatedIn } from '../_form/SettingsForm'
import styles from '../_form/settings-form.module.css'
import { BrandFileField, IconPreview, LogoPreview, WordmarkPreview } from './BrandFileField'
import { SharePictureField } from './SharePictureField'

export interface StoreEditorProps {
  fields: FlatForm
  version: number
  state: string
  history: readonly HistoryRow[]
  readOnly: string | null
  stated: Record<string, StatedIn>
  /** Whether this person may add photographs to the library. */
  canUpload: boolean
}

/**
 * Settings, Store details: the store's name and wordmark, the office's name, the logo for light and
 * dark grounds, the icon, what search engines and the browser tab show, the picture for shared links
 * and the season.
 *
 * The shop sells men's shirts only, and with one side open it shows the men's "one side" words in
 * place of the description and tab words when they are written. The store starts with none, so
 * that section is offered only where words stored before are there, to read, change or clear them.
 */
export function StoreEditor({ canUpload, ...props }: StoreEditorProps) {
  const standard = props.fields.name?.trim() || 'standard'
  const oneSideStored = Boolean(props.fields['oneSide.description.men']?.trim() || props.fields['oneSide.titleLine.men']?.trim())
  return (
    <SettingsForm group="store" documentKey="settings.store" toForm={storeToForm} {...props}>
      <Section id="store-name" title="Name" description="Shown in the header, browser tab, messages and the office.">
        <SettingField name="name" label="Store name" hint="As it should appear in a sentence. Up to 40 characters." maxLength={40} />
        <SettingField name="wordmark" label="Wordmark" hint="The name in the header and footer until you upload a logo. The standard wordmark is drawn; any other is shown as text, smaller when it is long. Up to 24 characters." maxLength={24} after={<WordmarkPreview />} />
        <SettingField name="officeName" label="Office name" hint="Shown beside the wordmark on every office page. Up to 40 characters." maxLength={40} />
      </Section>

      <Section id="store-logo" title="Logo" description="Shown in place of the wordmark in the shop, at checkout, on invoices and in the office. PNG or WebP with a clear background, up to 2 MB and at least 300 pixels wide.">
        <BrandFileField kind="logo" label="Logo" hint="For light backgrounds: the header, checkout and invoices." restore={`Use the ${standard} wordmark`} preview={<LogoPreview ground="light" />} />
        <BrandFileField kind="logoDark" label="Logo for dark backgrounds" hint="For the footer, in a light colour. Without one, the footer shows the wordmark." restore={`Use the ${standard} wordmark`} preview={<LogoPreview ground="dark" />} />
      </Section>

      <Section id="store-icon" title="Icon" description="Shown in the browser tab and when a customer adds the shop to a home screen.">
        <BrandFileField kind="icon" label="Icon" hint="A square PNG or WebP picture, up to 2 MB and at least 512 by 512 pixels." restore="Use the standard icon" preview={<IconPreview />} />
      </Section>

      <Section id="store-search" title="Search engines and browser tab" description="Used in search results, shared links and the browser tab for pages without their own description or title.">
        <SettingField name="description" label="Description" kind="lines" hint="One or two sentences, 50 to 160 characters." maxLength={160} />
        <SettingField name="titleLine" label="Title after the store name" hint="The browser tab shows the store name, a colon and this text. Up to 80 characters." maxLength={80} wide after={<SearchPreview />} />
      </Section>

      <Section
        id="store-share"
        title="Picture for shared links"
        description="Shown when a link to the shop is shared on WhatsApp, Facebook and similar services, for pages without a picture of their own. Products and journal stories show their own photographs."
      >
        <SharePictureField canUpload={canUpload && !props.readOnly} />
      </Section>

      <Section id="store-season" title="Season" description="Shown on the home page, New in and the collections.">
        <SettingField name="season" label="Season" hint="For example Winter 2026. Up to 30 characters." maxLength={30} />
      </Section>

      {oneSideStored ? (
        <Section id="store-one-side" title="Replacement text" description="Shown in place of the description and title above. Leave both fields empty to use the text above.">
          <SettingField name="oneSide.description.men" label="Replacement description" kind="lines" maxLength={160} optional />
          <SettingField name="oneSide.titleLine.men" label="Replacement title" maxLength={80} optional wide />
        </Section>
      ) : null}
    </SettingsForm>
  )
}

/** How a search result shows the store's pages, from what is typed. */
function SearchPreview() {
  const values = useFormValues()
  const title = `${values.name?.trim() || 'Store name'}: ${values.titleLine?.trim() || '…'}`
  return (
    <div className={styles.preview}>
      <span className={styles.previewLabel}>Search result preview</span>
      <span className={styles.previewTitle}>{title}</span>
      <span className={styles.previewText}>{values.description?.trim() || 'The description appears here.'}</span>
      <LiveNote>Pages without their own title show “{title}” in the browser tab.</LiveNote>
    </div>
  )
}
