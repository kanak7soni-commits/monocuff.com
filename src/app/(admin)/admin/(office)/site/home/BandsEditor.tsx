'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import type { HomeBandsDocument, HomeServicesBand } from '@/lib/site/content'
import { checkCopy } from '@/lib/site/copy-checks'
import { homeBandsFields } from '@/lib/site/copy-fields'
import { type FactOption, type FactValues } from '@/lib/site/facts'
import type { HistoryRow } from '@/lib/site/versions'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { CropPicker } from '@/ui/admin/CropPicker'
import { ConflictNotice, DraftBar, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { RepeatList } from '@/ui/admin/RepeatList'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Switch } from '@/ui/Switch'
import { toast } from '@/ui/Toast'
import { useShiftingErrors } from '../pages/editor-parts'
import { EditorLink, markEdited, Part } from './parts'
import styles from './editor.module.css'

const KEY = 'home.bands'

const LABELS: Record<string, string> = {
  'gifting.title': 'The gifting band’s title',
  'gifting.line': 'Its first line',
  'gifting.note': 'Its note',
  'gifting.categoryLabel': 'Its row under Shop by category',
  'atelier.image.src': 'The atelier photograph',
  'atelier.image.alt': 'Description of the atelier photograph',
  'atelier.caption': 'The caption',
  'atelier.title': 'The atelier band’s title',
  'atelier.intro': 'The paragraph',
  'atelier.services': 'The line about services',
  'services.title': 'Our services: its title',
  'services.sentence': 'Our services: the sentence',
  'services.fittingLink': 'Our services: the fitting link',
  'services.whatsappLink': 'Our services: the WhatsApp link',
}

/** Our services' three rows, each opening a fixed page (src/app/(shop)/[side]/HomeView.tsx). */
const SERVICE_ROWS = [
  { key: 'delivery', legend: 'The first row', opens: 'Opens Delivery (/help/delivery).' },
  { key: 'alterations', legend: 'The second row', opens: 'Opens Fittings and repairs at its alterations (/services/fittings#alterations).' },
  { key: 'repairs', legend: 'The third row', opens: 'Opens Fittings and repairs at its repairs (/services/fittings#repairs).' },
] as const

const labelFor = (path: string) =>
  LABELS[path] ??
  (path.startsWith('atelier.details')
    ? 'The three details'
    : path.startsWith('services.')
      ? `Our services: ${(SERVICE_ROWS.find((row) => path.startsWith(`services.${row.key}.`))?.legend ?? 'a row').toLowerCase()}`
      : path)

const ORDINALS = ['First', 'Second', 'Third']

export interface BandsEditorProps {
  value: HomeBandsDocument
  version: number
  state: string
  hasDraft: boolean
  facts: readonly FactOption[]
  paths: readonly string[]
  history: readonly HistoryRow[]
  readOnly: string | null
  canUpload: boolean
}

/**
 * The bands both home pages share (Site, Home pages, Gifting and atelier bands): the gifting band
 * (whether it shows, its title, first line, note and its row under Shop by category), the atelier
 * band (photograph and crop, caption, title, paragraph, the three details, the services line) and
 * Our services (title, sentence, the two links' words, the three rows). Kept as a draft until
 * published; Preview shows the Women home page with the draft.
 */
export function BandsEditor({ value: stored, version, state, hasDraft, facts, paths, history, readOnly, canUpload }: BandsEditorProps) {
  const uid = useId()
  const FORM = `${uid}form`
  const doc = useDocumentState(stored, version)
  const { value, setValue } = doc
  const [intent, setIntent] = useState<DraftIntent | null>(null)
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const { errors, reorder } = useShiftingErrors(form.errors, form.result)
  const failed = form.result && !form.result.ok ? form.result : null
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const notes = useMemo(() => checkCopy(homeBandsFields(value), { facts: values, sitePaths: { paths } }).notes, [value, values, paths])
  const gifting = (next: Partial<HomeBandsDocument['gifting']>) => {
    setValue((current) => ({ ...current, gifting: { ...current.gifting, ...next } }))
    markEdited(FORM)
  }
  const atelier = (next: Partial<HomeBandsDocument['atelier']>) => {
    setValue((current) => ({ ...current, atelier: { ...current.atelier, ...next } }))
    markEdited(FORM)
  }
  // Opened through bandsWithDefaults, so Our services is always there; the starting words otherwise.
  const band = value.services
  const services = (next: Partial<HomeServicesBand>) => {
    setValue((current) => (current.services ? { ...current, services: { ...current.services, ...next } } : current))
    markEdited(FORM)
  }
  const giftingOn = value.gifting.on !== false

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    setIntent(submitter?.value === 'publish' ? 'publish' : 'draft')
    form.onSubmit(event)
  }

  const tools = { idBase: uid, name: '', facts, values, paths, canUpload, readOnly: Boolean(readOnly), variant: 'page' as const, products: {}, rememberProduct: () => {} }

  return (
    <>
      <form id={FORM} onSubmit={onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(value)} />
        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">The gifting and atelier bands</legend>

            <Part
              id={`${uid}gifting`}
              title="The gifting band"
              hint={
                <>
                  After New in on both home pages: two gifts and the gift card. Each page chooses its own gifts: <EditorLink href="/admin/site/home/women">Women’s home page</EditorLink>, <EditorLink href="/admin/site/home/men">Men’s home page</EditorLink>.
                </>
              }
            >
              <Switch
                checked={giftingOn}
                onChange={(on) => gifting({ on })}
                label="Show the gifting band"
                description={giftingOn ? 'On both home pages, with its row under Shop by category.' : 'Not shown: turn it on again for the next gifting season. Its words are kept.'}
                disabled={Boolean(readOnly)}
              />
              <WordsField id={`${uid}gift-title`} name="gifting.title" label="Title" hint="In the house typeface: no amounts." value={value.gifting.title} onChange={(title) => gifting({ title })} error={errors['gifting.title']} max={40} serif />
              <WordsField id={`${uid}gift-line`} name="gifting.line" label="First line" hint="Under the title, for example the last day to order for delivery before the festival." value={value.gifting.line ?? ''} onChange={(line) => gifting({ line })} error={errors['gifting.line']} max={140} />
              <WordsField id={`${uid}gift-note`} name="gifting.note" label="Note" hint="In muted type under the first line." value={value.gifting.note} onChange={(note) => gifting({ note })} error={errors['gifting.note']} multiline rows={2} max={240} />
              <WordsField
                id={`${uid}gift-row`}
                name="gifting.categoryLabel"
                label="Its row under Shop by category"
                hint="Leads to the band. The lowest price of the gifts and the gift card follows it. In the house typeface: no amounts."
                value={value.gifting.categoryLabel}
                onChange={(categoryLabel) => gifting({ categoryLabel })}
                error={errors['gifting.categoryLabel']}
                max={48}
                serif
              />
            </Part>

            <Part id={`${uid}atelier`} title="The atelier band" hint="The dark band after the gifts on both home pages, with Inside the atelier and Book a fitting.">
              <PhotoPicker
                legend="Photograph"
                value={value.atelier.image.src ? value.atelier.image : null}
                onChange={(photo) => atelier({ image: { src: photo?.src ?? '', width: photo?.width, height: photo?.height, alt: photo?.alt ?? '', position: photo?.src === value.atelier.image.src ? value.atelier.image.position : undefined } })}
                errors={{ src: errors['atelier.image.src'], alt: errors['atelier.image.alt'] }}
                canUpload={canUpload && !readOnly}
                name="atelier.image"
              />
              <CropPicker
                legend="Where it is cropped"
                photo={value.atelier.image.src ? value.atelier.image : null}
                value={value.atelier.image.position}
                fallback="50% 40%"
                onChange={(position) => atelier({ image: { ...value.atelier.image, position } })}
                frames={[
                  { label: 'Phones', aspect: 1.6 },
                  { label: 'Tablets and computers', aspect: 1.5 },
                ]}
              />
              <WordsField id={`${uid}caption`} name="atelier.caption" label="Caption" hint="Under the photograph; the photographer’s name follows it." value={value.atelier.caption} onChange={(caption) => atelier({ caption })} error={errors['atelier.caption']} max={120} />
              <WordsField id={`${uid}atelier-title`} name="atelier.title" label="Title" hint="In the house typeface: no amounts." value={value.atelier.title} onChange={(title) => atelier({ title })} error={errors['atelier.title']} max={60} serif />
              <WordsField id={`${uid}atelier-intro`} name="atelier.intro" label="Paragraph" value={value.atelier.intro} onChange={(intro) => atelier({ intro })} error={errors['atelier.intro']} multiline rows={3} max={600} />
              <RepeatList
                legend="The three details"
                hint="Listed under the paragraph, each with its name in the house typeface. Move them to change their order."
                items={value.atelier.details}
                onChange={(details, order) => {
                  reorder('atelier.details', order)
                  atelier({ details })
                }}
                itemLabel={(detail, index) => detail.term || `${ORDINALS[index] ?? 'A'} detail`}
                min={3}
                max={3}
                render={(detail, index, update) => (
                  <div className={styles.pair}>
                    <WordsField id={`${uid}detail-${index}-term`} name={`atelier.details.${index}.term`} label="Name" value={detail.term} onChange={(term) => update({ ...detail, term })} error={errors[`atelier.details.${index}.term`]} max={40} serif />
                    <WordsField id={`${uid}detail-${index}-text`} name={`atelier.details.${index}.text`} label="Description" value={detail.text} onChange={(text) => update({ ...detail, text })} error={errors[`atelier.details.${index}.text`]} multiline rows={2} max={200} />
                  </div>
                )}
              />
              <WordsField
                id={`${uid}services`}
                name="atelier.services"
                label="The line about services"
                hint="Under the details. Links can be added."
                value={value.atelier.services}
                onChange={(services) => atelier({ services })}
                error={errors['atelier.services']}
                multiline
                rows={2}
                max={300}
                links
              />
            </Part>

            {band ? (
              <Part
                id={`${uid}services-band`}
                title="Our services"
                hint="At the foot of both home pages. From 768 px the sentence and its two links; on phones the title and the three rows. Write the days as facts, so they follow Settings, Policies."
              >
                <WordsField id={`${uid}services-title`} name="services.title" label="Title" hint="On phones, above the rows. In the house typeface: no amounts." value={band.title} onChange={(title) => services({ title })} error={errors['services.title']} max={40} serif />
                <WordsField
                  id={`${uid}services-sentence`}
                  name="services.sentence"
                  label="The sentence"
                  hint="From 768 px, in large house type. No amounts."
                  value={band.sentence}
                  onChange={(sentence) => services({ sentence })}
                  error={errors['services.sentence']}
                  multiline
                  rows={3}
                  max={240}
                  serif
                />
                <div className={styles.pair}>
                  <WordsField id={`${uid}services-fitting`} name="services.fittingLink" label="The fitting link’s words" hint="Under the sentence. Opens Fittings and repairs (/services/fittings)." value={band.fittingLink} onChange={(fittingLink) => services({ fittingLink })} error={errors['services.fittingLink']} max={48} />
                  <WordsField id={`${uid}services-whatsapp`} name="services.whatsappLink" label="The WhatsApp link’s words" hint="Beside it. Opens a chat on the number in Settings, Contact and legal." value={band.whatsappLink} onChange={(whatsappLink) => services({ whatsappLink })} error={errors['services.whatsappLink']} max={48} />
                </div>
                {SERVICE_ROWS.map((row) => (
                  <fieldset key={row.key} className={styles.sentence}>
                    <legend className={styles.chalkLegend}>{row.legend}</legend>
                    <div className={styles.pair}>
                      <WordsField id={`${uid}services-${row.key}-name`} name={`services.${row.key}.name`} label="Name" hint={row.opens} value={band[row.key].name} onChange={(name) => services({ [row.key]: { ...band[row.key], name } })} error={errors[`services.${row.key}.name`]} max={40} />
                      <WordsField id={`${uid}services-${row.key}-text`} name={`services.${row.key}.text`} label="Line" hint="In muted type under the name." value={band[row.key].text} onChange={(text) => services({ [row.key]: { ...band[row.key], text } })} error={errors[`services.${row.key}.text`]} multiline rows={2} max={160} />
                    </div>
                  </fieldset>
                ))}
              </Part>
            ) : null}
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={labelFor} />
      </form>

      <DraftBar
        form={FORM}
        version={doc.version}
        state={state}
        drafts
        hasDraft={hasDraft}
        previewHref="/admin/preview/home/women?from=bands"
        pending={form.pending}
        intent={intent}
        discard={{ action: discardDocumentDraftAction, hidden: { key: KEY, version: String(doc.version) } }}
        readOnly={readOnly}
      />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          outcome="It becomes the draft, to check and publish."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key: KEY, version: String(doc.version) },
                  onRestored: (result) => {
                    if (result.value && result.version) doc.replace(result.value as HomeBandsDocument, result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}
