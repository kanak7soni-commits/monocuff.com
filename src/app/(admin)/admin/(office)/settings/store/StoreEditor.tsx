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
 * the browser tab show, the season, and the wording used while the shop sells one side.
 */
export function StoreEditor(props: StoreEditorProps) {
  return (
    <SettingsForm group="store" documentKey="settings.store" toForm={storeToForm} {...props}>
      <Section id="store-name" title="Name" description="How customers and staff read the store’s name: in the header, the browser tab, messages and the office.">
        <SettingField name="name" label="Store name" hint="As customers read it, in words with capitals where they belong. Up to 40 characters." maxLength={40} />
        <SettingField name="wordmark" label="Wordmark" hint="The letters in the header and footer, usually the name in capitals. Up to 24 characters." maxLength={24} />
        <SettingField name="officeName" label="The office’s name" hint="Beside the wordmark at the top of every office page. Up to 40 characters." maxLength={40} />
      </Section>

      <Section id="store-search" title="Search engines and the browser tab" description="What a search result or a shared link shows for a page that has no description of its own, and the tab’s title on such a page.">
        <SettingField name="description" label="Description" kind="lines" hint="One or two sentences, 50 to 160 characters." maxLength={160} />
        <SettingField name="titleLine" label="Words after the name in the tab" hint="The tab reads the name, a colon and these words. Up to 80 characters." maxLength={80} wide after={<SearchPreview />} />
      </Section>

      <Section id="store-season" title="Season" description="The season named on the home pages, New in and the collections.">
        <SettingField name="season" label="Season" hint="For example Winter 2026. Up to 30 characters." maxLength={30} />
      </Section>

      <Section
        id="store-one-side"
        title="While the shop sells one side"
        description="Shown instead of the words above while Women or Men is closed (Catalogue, Women and Men). Leave a box empty to keep the words above."
      >
        <SettingField name="oneSide.description.women" label="Description while only women’s clothing is sold" kind="lines" maxLength={160} optional />
        <SettingField name="oneSide.titleLine.women" label="Words after the name, women’s clothing only" maxLength={80} optional wide />
        <SettingField name="oneSide.description.men" label="Description while only men’s clothing is sold" kind="lines" maxLength={160} optional />
        <SettingField name="oneSide.titleLine.men" label="Words after the name, men’s clothing only" maxLength={80} optional wide />
      </Section>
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
