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
  'making.title': 'The making band: its title',
  'services.title': 'Our services: its title',
  'services.sentence': 'Our services: help with size',
  'services.whatsappLink': 'Our services: the WhatsApp link',
  'services.delivery.name': 'Our services: the delivery row’s name',
  'services.delivery.text': 'Our services: the delivery row’s line',
  'services.returns.name': 'Our services: the returns row’s name',
  'services.returns.text': 'Our services: the returns row’s line',
}

const ORDINALS = ['first', 'second', 'third']

function labelFor(path: string): string {
  if (LABELS[path]) return LABELS[path]
  const fact = /^making\.facts\.(\d)\.(title|text)$/.exec(path)
  if (fact) return `The making band: the ${ORDINALS[Number(fact[1])] ?? 'next'} fact’s ${fact[2] === 'title' ? 'heading' : 'words'}`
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
 * The bands both home pages share (Site, Home pages, Our services): the making band (its title and
 * up to three facts) and Our services (its title, the delivery and returns rows, which open Delivery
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
            <legend className="visually-hidden">The making band and Our services</legend>

            {making ? (
              <Part
                id={`${uid}making-band`}
                title="The making band"
                hint="On the dark green band after the fabric story: a title and up to three plain facts about how the shirts are made, every word in the house typeface (no amounts). State only what is true of every shirt. Beside them, the marker paper shows the drawing of a shirt’s pieces laid out for cutting."
              >
                <WordsField id={`${uid}making-title`} name="making.title" label="Title" value={making.title} onChange={(title) => setMaking({ title })} error={errors['making.title']} max={60} serif />
                {making.facts.map((fact, index) => (
                  <fieldset key={index} className={styles.sentence}>
                    <legend className={styles.chalkLegend}>The {ORDINALS[index]} fact</legend>
                    <div className={styles.pair}>
                      <WordsField id={`${uid}making-${index}-title`} name={`making.facts.${index}.title`} label="Heading" value={fact.title} onChange={(title) => setFact(index, { title })} error={errors[`making.facts.${index}.title`]} max={40} serif />
                      <WordsField id={`${uid}making-${index}-text`} name={`making.facts.${index}.text`} label="Words" value={fact.text} onChange={(text) => setFact(index, { text })} error={errors[`making.facts.${index}.text`]} multiline rows={2} max={200} serif />
                    </div>
                    {making.facts.length > 1 && !readOnly ? (
                      <div>
                        <Button type="button" variant="text" onClick={() => setMaking({ facts: making.facts.filter((_, i) => i !== index) })}>
                          Remove the {ORDINALS[index]} fact
                        </Button>
                      </div>
                    ) : null}
                  </fieldset>
                ))}
                {making.facts.length < 3 && !readOnly ? (
                  <div>
                    <Button type="button" variant="secondary" onClick={() => setMaking({ facts: [...making.facts, { ...NEW_FACT }] })}>
                      Add a fact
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
                title="Our services"
                hint="Near the foot of the home page: three columns from 768 px, rows on phones. Write the amounts and days as facts, so they follow Settings, Policies: {{deliveryCharges}} words the delivery rule itself, and reads right when delivery is free."
              >
                <WordsField id={`${uid}services-title`} name="services.title" label="Title" hint="Above the columns. In the house typeface: no amounts." value={band.title} onChange={(title) => services({ title })} error={errors['services.title']} max={40} serif />
                <fieldset className={styles.sentence}>
                  <legend className={styles.chalkLegend}>The delivery row</legend>
                  <div className={styles.pair}>
                    <WordsField id={`${uid}services-delivery-name`} name="services.delivery.name" label="Name" hint="Opens Delivery (/help/delivery). In the house typeface: no amounts." value={band.delivery.name} onChange={(name) => services({ delivery: { ...band.delivery, name } })} error={errors['services.delivery.name']} max={40} serif />
                    <WordsField id={`${uid}services-delivery-text`} name="services.delivery.text" label="Line" hint="In muted type under the name." value={band.delivery.text} onChange={(text) => services({ delivery: { ...band.delivery, text } })} error={errors['services.delivery.text']} multiline rows={2} max={160} />
                  </div>
                </fieldset>
                <fieldset className={styles.sentence}>
                  <legend className={styles.chalkLegend}>The returns row</legend>
                  <div className={styles.pair}>
                    <WordsField id={`${uid}services-returns-name`} name="services.returns.name" label="Name" hint="Opens Returns & exchanges (/help/returns). In the house typeface: no amounts." value={returnsRow.name} onChange={(name) => services({ returns: { ...returnsRow, name } })} error={errors['services.returns.name']} max={40} serif />
                    <WordsField id={`${uid}services-returns-text`} name="services.returns.text" label="Line" hint="In muted type under the name." value={returnsRow.text} onChange={(text) => services({ returns: { ...returnsRow, text } })} error={errors['services.returns.text']} multiline rows={2} max={160} />
                  </div>
                </fieldset>
                <WordsField
                  id={`${uid}services-sentence`}
                  name="services.sentence"
                  label="Help with size"
                  hint="The third column, under Help with size."
                  value={band.sentence}
                  onChange={(sentence) => services({ sentence })}
                  error={errors['services.sentence']}
                  multiline
                  rows={3}
                  max={240}
                />
                <WordsField id={`${uid}services-whatsapp`} name="services.whatsappLink" label="The WhatsApp link’s words" hint="Under help with size. Opens a chat on the number in Settings, Contact and legal." value={band.whatsappLink} onChange={(whatsappLink) => services({ whatsappLink })} error={errors['services.whatsappLink']} max={48} />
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
