'use client'

import { META_MAX } from '@/lib/site/copy-checks'
import type { FactOption } from '@/lib/site/facts'
import { storeToForm, type FlatForm } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import { LiveNote, Section, SettingField, SettingsForm, useFactReader, useFormValues, type StatedIn } from '../_form/SettingsForm'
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
  facts: readonly FactOption[]
  /** The shop's address as search results show it. */
  address: string
}

/**
 * Settings, Store details: the store's name and wordmark, the office's name, the logo for light and
 * dark grounds, the icon, the home page's title and description in search results, the picture for
 * shared links, the codes for Google and Meta and the season.
 *
 * The shop sells men's clothing only, and with one side open it shows the men's "one side" words in
 * place of the description and title when they are written. The store starts with none, so
 * that section is offered only where words stored before are there, to read, change or clear them.
 */
export function StoreEditor({ canUpload, address, ...props }: StoreEditorProps) {
  const standard = props.fields.name?.trim() || 'standard'
  const oneSideStored = Boolean(props.fields['oneSide.description.men']?.trim() || props.fields['oneSide.titleLine.men']?.trim())
  return (
    <SettingsForm group="store" documentKey="settings.store" toForm={storeToForm} {...props}>
      <Section id="store-name" title="Name" description="Shown in the header, browser tab, messages and the office.">
        <SettingField name="name" label="Store name" hint="As it should appear in a sentence. Up to 40 characters." maxLength={40} />
        <SettingField name="wordmark" label="Wordmark" hint="The name shown in the header and footer until you upload a logo. The standard wordmark has its own lettering; any other name is shown in the heading font, and a long name in smaller letters. Up to 24 characters." maxLength={24} after={<WordmarkPreview />} />
        <SettingField name="officeName" label="Office name" hint="Shown beside the wordmark on every office page. Up to 40 characters." maxLength={40} />
      </Section>

      <Section id="store-logo" title="Logo" description="Shown in place of the wordmark in the shop, at checkout, on invoices and in the office. PNG or WebP with a transparent background, up to 2 MB and at least 300 pixels wide.">
        <BrandFileField kind="logo" label="Logo" hint="For light backgrounds: the header, checkout and invoices." restore={`Use the ${standard} wordmark`} preview={<LogoPreview ground="light" />} />
        <BrandFileField kind="logoDark" label="Logo for dark backgrounds" hint="For the footer, in a light colour. Without one, the footer shows the wordmark." restore={`Use the ${standard} wordmark`} preview={<LogoPreview ground="dark" />} />
      </Section>

      <Section id="store-icon" title="Icon" description="Shown in the browser tab and when a customer adds the shop to a home screen.">
        <BrandFileField kind="icon" label="Icon" hint="A square PNG or WebP picture, up to 2 MB and at least 512 by 512 pixels." restore="Use the standard icon" preview={<IconPreview />} />
      </Section>

      <Section id="store-search" title="Home page in search results" description="Shown when the home page appears in search results, in shared links and in the browser tab. To edit the title and description of another page, open it in Products, Collections, Fabrics, Pages or Journal.">
        <SettingField name="titleLine" label="Title after the store name" hint="Follows the store name and a colon. Up to 80 characters; search engines usually show about 60 in total." maxLength={80} wide facts />
        <SettingField name="description" label="Description" kind="lines" hint="One or two sentences, 50 to 160 characters including details inserted from Settings." facts after={<SearchPreview address={address} />} />
      </Section>

      <Section
        id="store-share"
        title="Picture for shared links"
        description="Shown when a link to the shop is shared on WhatsApp, Facebook and similar services, for pages without a picture of their own. Products and journal stories show their own photographs."
      >
        <SharePictureField canUpload={canUpload && !props.readOnly} />
      </Section>

      <Section id="store-verification" title="Google and Meta" description="Codes that confirm to Google Search Console and Meta Business Suite that you own this website. Each is added to every page of the shop and is not visible to customers.">
        <SettingField name="verification.google" label="Google verification code" optional hint="In Search Console, choose the HTML tag method, then copy the tag or the code in it." maxLength={300} />
        <SettingField name="verification.meta" label="Meta verification code" optional hint="In Meta Business Suite, under Domains, choose the meta tag method, then copy the tag or the code in it." maxLength={300} />
      </Section>

      <Section id="store-season" title="Season" description="Shown above the headline of the home page, in the introduction to New in and above Shop the look, unless you have written other words there. The home page also names it beside New in while there are fewer than three new items.">
        <SettingField name="season" label="Season" hint="For example Winter 2026. Up to 30 characters." maxLength={30} />
      </Section>

      {oneSideStored ? (
        <Section id="store-one-side" title="Replacement text" description="Shown in place of the description and title above. Leave both fields blank to use the text above.">
          <SettingField name="oneSide.description.men" label="Replacement description" kind="lines" maxLength={300} optional facts />
          <SettingField name="oneSide.titleLine.men" label="Replacement title" maxLength={80} optional wide facts />
        </Section>
      ) : null}
    </SettingsForm>
  )
}

/** How a search result shows the home page, from what is typed, with the values of its facts. */
function SearchPreview({ address }: { address: string }) {
  const values = useFormValues()
  const read = useFactReader()
  // The replacement text, where there is some, is what the shop shows.
  const words = (name: 'titleLine' | 'description') => read(values[`oneSide.${name}.men`]?.trim() || values[name]?.trim() || '')
  const description = words('description')
  return (
    <div className={styles.preview}>
      <span className={styles.previewLabel}>Search result preview</span>
      <span className={styles.previewTitle}>
        {values.name?.trim() || 'Store name'}: {words('titleLine') || '…'}
      </span>
      <span className={styles.previewText}>{address}</span>
      <span className={styles.previewText}>{description || 'The description appears here.'}</span>
      <LiveNote>
        {description.length > META_MAX ? `The description has ${description.length} characters. Keep it to ${META_MAX}.` : `The description has ${description.length} of ${META_MAX} characters.`}
      </LiveNote>
    </div>
  )
}
