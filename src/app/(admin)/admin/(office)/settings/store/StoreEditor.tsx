'use client'

import { storeToForm, type FlatForm } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import { LiveNote, Section, SettingField, SettingsForm, useFormValues, type StatedIn } from '../_form/SettingsForm'
import styles from '../_form/settings-form.module.css'

export interface StoreEditorProps {
  fields: FlatForm
  version: number
  state: string
  history: readonly HistoryRow[]
  readOnly: string | null
  stated: Record<string, StatedIn>
}

/**
 * Settings, Store details: the store's name and wordmark, the office's name, what search engines and
 * the browser tab show, and the season.
 *
 * The shop sells men's shirts only, and with one side open it shows the men's "one side" words in
 * place of the description and tab words when they are written. The store starts with none, so
 * that section is offered only where words stored before are there, to read, change or clear them.
 */
export function StoreEditor(props: StoreEditorProps) {
  const oneSideStored = Boolean(props.fields['oneSide.description.men']?.trim() || props.fields['oneSide.titleLine.men']?.trim())
  return (
    <SettingsForm group="store" documentKey="settings.store" toForm={storeToForm} {...props}>
      <Section id="store-name" title="Name" description="Shown in the header, browser tab, messages and the office.">
        <SettingField name="name" label="Store name" hint="As it should appear in a sentence. Up to 40 characters." maxLength={40} />
        <SettingField name="wordmark" label="Wordmark" hint="The name in the header and footer. The standard wordmark is shown as a logo; any other is shown as text. Up to 24 characters." maxLength={24} />
        <SettingField name="officeName" label="Office name" hint="Shown beside the wordmark on every office page. Up to 40 characters." maxLength={40} />
      </Section>

      <Section id="store-search" title="Search engines and browser tab" description="Used in search results, shared links and the browser tab for pages without their own description or title.">
        <SettingField name="description" label="Description" kind="lines" hint="One or two sentences, 50 to 160 characters." maxLength={160} />
        <SettingField name="titleLine" label="Title after the store name" hint="The browser tab shows the store name, a colon and this text. Up to 80 characters." maxLength={80} wide after={<SearchPreview />} />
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
