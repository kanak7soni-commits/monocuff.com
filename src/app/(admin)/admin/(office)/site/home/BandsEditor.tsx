'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import type { HomeBandsDocument, HomeMakingBand, HomeServicesBand } from '@/lib/site/content'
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
import { Button } from '@/ui/Button'
import { toast } from '@/ui/Toast'
import { useShiftingErrors } from '../pages/editor-parts'
import { markEdited, Part } from './parts'
import styles from './editor.module.css'

const KEY = 'home.bands'

const LABELS: Record<string, string> = {
  'making.title': 'Why choose us: title',
  'services.title': 'Services: title',
  'services.sentence': 'Services: size assistance',
  'services.whatsappLink': 'Services: WhatsApp link',
  'services.delivery.name': 'Services: delivery heading',
  'services.delivery.text': 'Services: delivery text',
  'services.returns.name': 'Services: returns heading',
  'services.returns.text': 'Services: returns text',
}


function labelFor(path: string): string {
  if (LABELS[path]) return LABELS[path]
  const fact = /^making\.facts\.(\d)\.(title|text)$/.exec(path)
  if (fact) return `Why choose us: point ${Number(fact[1]) + 1}, ${fact[2] === 'title' ? 'heading' : 'text'}`
  return path
}

/** A fact the editor adds: empty, to write. */
const NEW_FACT = { title: '', text: '' }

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
 * The bands both home pages share (Site, Home pages, Our services): Why choose us (its title and
 * up to three facts) and the services (its title, the delivery and returns rows, which open Delivery
 * and Returns & exchanges, the help with size and the WhatsApp link's words). Stitchford has no gifting
 * season, no atelier and no fittings, alterations or repairs (STITCHFORD.md §8), so the gifting band,
 * the atelier band, the fitting link and the alterations and repairs rows are no longer edited here.
 * Kept as a draft until published; Preview shows the home page with the draft.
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
  // Opened through bandsWithDefaults, so both bands and the returns row are always there; the starting words otherwise.
  const band = value.services
  const returnsRow = band?.returns ?? { name: '', text: '' }
  const making = value.making
  const services = (next: Partial<HomeServicesBand>) => {
    setValue((current) => (current.services ? { ...current, services: { ...current.services, ...next } } : current))
    markEdited(FORM)
  }
  const setMaking = (next: Partial<HomeMakingBand>) => {
    setValue((current) => (current.making ? { ...current, making: { ...current.making, ...next } } : current))
    markEdited(FORM)
  }
  const setFact = (index: number, next: Partial<HomeMakingBand['facts'][number]>) =>
    setMaking({ facts: (making?.facts ?? []).map((fact, i) => (i === index ? { ...fact, ...next } : fact)) })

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
            <legend className="visually-hidden">Why choose us and services</legend>

            {making ? (
              <Part
                id={`${uid}making-band`}
                title="Why choose us"
                hint="A title and up to three points on the dark green section, shown beside a drawing of a shirt pattern. Each point must be true of every product. Prices cannot be used in these fields."
              >
                <WordsField id={`${uid}making-title`} name="making.title" label="Title" value={making.title} onChange={(title) => setMaking({ title })} error={errors['making.title']} max={60} serif />
                {making.facts.map((fact, index) => (
                  <fieldset key={index} className={styles.sentence}>
                    <legend className={styles.chalkLegend}>Point {index + 1}</legend>
                    <div className={styles.pair}>
                      <WordsField id={`${uid}making-${index}-title`} name={`making.facts.${index}.title`} label="Heading" value={fact.title} onChange={(title) => setFact(index, { title })} error={errors[`making.facts.${index}.title`]} max={40} serif />
                      <WordsField id={`${uid}making-${index}-text`} name={`making.facts.${index}.text`} label="Text" value={fact.text} onChange={(text) => setFact(index, { text })} error={errors[`making.facts.${index}.text`]} multiline rows={2} max={200} serif />
                    </div>
                    {making.facts.length > 1 && !readOnly ? (
                      <div>
                        <Button type="button" variant="text" onClick={() => setMaking({ facts: making.facts.filter((_, i) => i !== index) })}>
                          Remove point {index + 1}
                        </Button>
                      </div>
                    ) : null}
                  </fieldset>
                ))}
                {making.facts.length < 3 && !readOnly ? (
                  <div>
                    <Button type="button" variant="secondary" onClick={() => setMaking({ facts: [...making.facts, { ...NEW_FACT }] })}>
                      Add point
                    </Button>
                  </div>
                ) : null}
                {errors['making.facts'] ? (
                  <p role="alert" className={styles.countOver}>
                    {errors['making.facts']}
                  </p>
                ) : null}
              </Part>
            ) : null}

            {band ? (
              <Part
                id={`${uid}services-band`}
                title="Services"
                hint="Delivery, returns and size assistance, near the foot of the home page. Insert amounts and days as facts so that they follow Settings, Policies; {{deliveryCharges}} states the full delivery charge."
              >
                <WordsField id={`${uid}services-title`} name="services.title" label="Title" hint="Prices cannot be used in this field." value={band.title} onChange={(title) => services({ title })} error={errors['services.title']} max={40} serif />
                <fieldset className={styles.sentence}>
                  <legend className={styles.chalkLegend}>Delivery</legend>
                  <div className={styles.pair}>
                    <WordsField id={`${uid}services-delivery-name`} name="services.delivery.name" label="Heading" hint="Links to /help/delivery. Prices cannot be used in this field." value={band.delivery.name} onChange={(name) => services({ delivery: { ...band.delivery, name } })} error={errors['services.delivery.name']} max={40} serif />
                    <WordsField id={`${uid}services-delivery-text`} name="services.delivery.text" label="Text" hint="Shown under the heading." value={band.delivery.text} onChange={(text) => services({ delivery: { ...band.delivery, text } })} error={errors['services.delivery.text']} multiline rows={2} max={160} />
                  </div>
                </fieldset>
                <fieldset className={styles.sentence}>
                  <legend className={styles.chalkLegend}>Returns</legend>
                  <div className={styles.pair}>
                    <WordsField id={`${uid}services-returns-name`} name="services.returns.name" label="Heading" hint="Links to /help/returns. Prices cannot be used in this field." value={returnsRow.name} onChange={(name) => services({ returns: { ...returnsRow, name } })} error={errors['services.returns.name']} max={40} serif />
                    <WordsField id={`${uid}services-returns-text`} name="services.returns.text" label="Text" hint="Shown under the heading." value={returnsRow.text} onChange={(text) => services({ returns: { ...returnsRow, text } })} error={errors['services.returns.text']} multiline rows={2} max={160} />
                  </div>
                </fieldset>
                <WordsField
                  id={`${uid}services-sentence`}
                  name="services.sentence"
                  label="Size assistance"
                  hint="Shown in the third column."
                  value={band.sentence}
                  onChange={(sentence) => services({ sentence })}
                  error={errors['services.sentence']}
                  multiline
                  rows={3}
                  max={240}
                />
                <WordsField id={`${uid}services-whatsapp`} name="services.whatsappLink" label="WhatsApp link text" hint="Opens a chat with the number in Settings, Contact and legal." value={band.whatsappLink} onChange={(whatsappLink) => services({ whatsappLink })} error={errors['services.whatsappLink']} max={48} />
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
          outcome="The restored version is saved as a draft."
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
