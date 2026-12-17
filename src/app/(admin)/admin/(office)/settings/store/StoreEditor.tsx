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
      <Section id="store-name" title="Name" description="How customers and staff read the store’s name: in the header, the browser tab, messages and the office.">
        <SettingField name="name" label="Store name" hint="As customers read it in a sentence, with capitals only where the name has them. Up to 40 characters." maxLength={40} />
        <SettingField name="wordmark" label="Wordmark" hint="The name as the header and footer write it. While it is the starting wordmark the shop shows the drawn one; any other is set as text. Up to 24 characters." maxLength={24} />
        <SettingField name="officeName" label="The office’s name" hint="Beside the wordmark at the top of every office page. Up to 40 characters." maxLength={40} />
      </Section>

      <Section id="store-search" title="Search engines and the browser tab" description="What a search result or a shared link shows for a page that has no description of its own, and the tab’s title on such a page.">
        <SettingField name="description" label="Description" kind="lines" hint="One or two sentences, 50 to 160 characters." maxLength={160} />
        <SettingField name="titleLine" label="Words after the name in the tab" hint="The tab reads the name, a colon and these words. Up to 80 characters." maxLength={80} wide after={<SearchPreview />} />
      </Section>

      <Section id="store-season" title="Season" description="The season named on the home pages, New in and the collections.">
        <SettingField name="season" label="Season" hint="For example Winter 2026. Up to 30 characters." maxLength={30} />
      </Section>

      {oneSideStored ? (
        <Section id="store-one-side" title="Words shown instead" description="The shop shows these in place of the description and tab words above. Empty both boxes to use the words above.">
          <SettingField name="oneSide.description.men" label="Description shown instead" kind="lines" maxLength={160} optional />
          <SettingField name="oneSide.titleLine.men" label="Tab words shown instead" maxLength={80} optional wide />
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
      <span className={styles.previewLabel}>How a search result shows it</span>
      <span className={styles.previewTitle}>{title}</span>
      <span className={styles.previewText}>{values.description?.trim() || 'The description appears here.'}</span>
      <LiveNote>The browser tab on a page without a title of its own reads “{title}”.</LiveNote>
    </div>
  )
}
