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
import { ConflictNotice, DraftBar, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { toast } from '@/ui/Toast'
import { useShiftingErrors } from '../pages/editor-parts'
import { markEdited, Part } from './parts'
import styles from './editor.module.css'

const KEY = 'home.bands'

const LABELS: Record<string, string> = {
  'services.title': 'Our services: its title',
  'services.sentence': 'Our services: the sentence',
  'services.whatsappLink': 'Our services: the WhatsApp link',
  'services.delivery.name': 'Our services: the row’s name',
  'services.delivery.text': 'Our services: the row’s line',
}

const labelFor = (path: string) => LABELS[path] ?? path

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
 * The band both home pages share (Site, Home pages, Our services): its title, sentence, the
 * WhatsApp link's words and its row, which opens Delivery. monocuff has no gifting season, no
 * atelier and no fittings, alterations or repairs (MONOCUFF.md §8), so the gifting band, the atelier
 * band, the fitting link and the alterations and repairs rows are no longer edited here. Kept as a
 * draft until published; Preview shows the home page with the draft.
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
  const { errors } = useShiftingErrors(form.errors, form.result)
  const failed = form.result && !form.result.ok ? form.result : null
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const notes = useMemo(() => checkCopy(homeBandsFields(value), { facts: values, sitePaths: { paths } }).notes, [value, values, paths])
  // Opened through bandsWithDefaults, so Our services is always there; the starting words otherwise.
  const band = value.services
  const services = (next: Partial<HomeServicesBand>) => {
    setValue((current) => (current.services ? { ...current, services: { ...current.services, ...next } } : current))
    markEdited(FORM)
  }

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
            <legend className="visually-hidden">Our services</legend>

            {band ? (
              <Part
                id={`${uid}services-band`}
                title="Our services"
                hint="At the foot of the home page. From 768 px the sentence and its link; on phones the title and the row. Write the days as facts, so they follow Settings, Policies."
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
                <WordsField id={`${uid}services-whatsapp`} name="services.whatsappLink" label="The WhatsApp link’s words" hint="Under the sentence. Opens a chat on the number in Settings, Contact and legal." value={band.whatsappLink} onChange={(whatsappLink) => services({ whatsappLink })} error={errors['services.whatsappLink']} max={48} />
                <fieldset className={styles.sentence}>
                  <legend className={styles.chalkLegend}>The row</legend>
                  <div className={styles.pair}>
                    <WordsField id={`${uid}services-delivery-name`} name="services.delivery.name" label="Name" hint="Opens Delivery (/help/delivery)." value={band.delivery.name} onChange={(name) => services({ delivery: { ...band.delivery, name } })} error={errors['services.delivery.name']} max={40} />
                    <WordsField id={`${uid}services-delivery-text`} name="services.delivery.text" label="Line" hint="In muted type under the name." value={band.delivery.text} onChange={(text) => services({ delivery: { ...band.delivery, text } })} error={errors['services.delivery.text']} multiline rows={2} max={160} />
                  </div>
                </fieldset>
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
        previewHref="/admin/preview/home/men?from=bands"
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
