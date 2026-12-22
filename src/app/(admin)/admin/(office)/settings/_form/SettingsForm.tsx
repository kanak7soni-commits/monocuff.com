'use client'

import Link from 'next/link'
import { createContext, useContext, useEffect, useRef, type FormEvent, type ReactNode } from 'react'
import { restoreDocumentAction } from '@/app/actions/admin/site/documents'
import { saveSettingsAction } from '@/app/actions/admin/site/settings'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import type { FlatForm, FormGroup } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConflictNotice, DraftBar, useDocumentState, type DocumentState } from '@/ui/admin/DraftBar'
import { FactsMenu, hintWithReading, onTheShop } from '@/ui/admin/FactsMenu'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from './settings-form.module.css'

/*
 * The owner's settings screens (Shop status, Store details, Contact and legal, Policies, Delivery) share one
 * form: every value is a field named by its path in the settings document, held as text while staff
 * type (src/lib/site/settings-forms.ts), sent as named fields to saveSettingsAction with the group
 * and the version the screen was opened at. It publishes on save, refuses a save over a newer
 * version (ConflictNotice), lists every version with Restore, and keeps everything read-only for
 * someone who may only look (managers and assistants).
 */

/** Where a value is stated (whereSettingsStated, worked out on the server). */
export interface StatedIn {
  facts: { name: string; label: string }[]
  places: { label: string; officeHref: string }[]
}

interface FormContext {
  formId: string
  doc: DocumentState<FlatForm>
  errors: Record<string, string>
  readOnly: boolean
  stated: Record<string, StatedIn>
  facts: readonly FactOption[]
  set: (name: string, value: string) => void
}

const Context = createContext<FormContext | null>(null)

/** The form's state and `set`, for a screen's own controls (the choice of status, the payment methods). */
export function useSettingsForm(): FormContext {
  const context = useContext(Context)
  if (!context) throw new Error('Settings fields render inside SettingsForm.')
  return context
}

/** The form's values as they are now (for previews beside the fields). */
export function useFormValues(): FlatForm {
  return useSettingsForm().doc.value
}

const factReadings = (facts: readonly FactOption[]) => Object.fromEntries(facts.map((fact) => [fact.name, fact.value])) as FactValues

/** Reads words with the facts in them as their values now, for a preview beside the fields. */
export function useFactReader(): (text: string) => string {
  const { facts } = useSettingsForm()
  return (text) => withFacts(text, factReadings(facts))
}

/** One of the form's values, for a field drawn by a screen itself: what it holds, the problems by path, and a way to change it. */
export function useSetting(name: string): { value: string; set: (value: string) => void; errors: Record<string, string> } {
  const { formId, doc, errors, set } = useSettingsForm()
  return {
    value: doc.value[name] ?? '',
    set: (value) => {
      set(name, value)
      // The form hears no event from a value kept in state: this tells it that there are changes to save.
      document.getElementById(formId)?.dispatchEvent(new Event('site-edit'))
    },
    errors,
  }
}

export interface SettingsFormProps {
  group: FormGroup
  /** The document key, for restoring versions ("settings.policies"). */
  documentKey: string
  /** The document as fields (`…ToForm`). */
  fields: FlatForm
  version: number
  /** The state line ("Last changed today at 3:40 pm by Priya Nair."), worked out on the server. */
  state: string
  history: readonly HistoryRow[]
  /** Why this person cannot change it, or null. */
  readOnly: string | null
  /** For each field, the stored words that state it ("Pages that use this value"). */
  stated?: Record<string, StatedIn>
  /** Every fact with its value now, for the fields that may hold them. */
  facts?: readonly FactOption[]
  /** Turns a restored version (the document) back into fields. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each screen passes its own group's converter
  toForm: (value: any) => FlatForm
  children: ReactNode
}

/** The settings form: its fields (children), the problems, the bar with Save, and the versions. */
export function SettingsForm({ group, documentKey, fields, version, state, history, readOnly, stated = {}, facts = [], toForm, children }: SettingsFormProps) {
  const formId = `settings-${group}`
  const doc = useDocumentState(fields, version)
  const formRef = useRef<HTMLFormElement>(null)
  const form = useAdminForm<SiteResult>(saveSettingsAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  // A link from another screen to a part of this one arrives before the form does, so the form goes to its part.
  useEffect(() => {
    const part = window.location.hash.slice(1)
    if (part) document.getElementById(part)?.scrollIntoView()
  }, [])
  const failed = form.result && !form.result.ok ? form.result : null
  const set = (name: string, value: string) => {
    doc.setValue((current) => ({ ...current, [name]: value }))
    // A switch pressed or a row added, moved or removed is a change too, though no field says so (useUnsavedChanges).
    formRef.current?.dispatchEvent(new Event('site-edit'))
  }

  return (
    <Context.Provider value={{ formId, doc, errors: form.errors, readOnly: Boolean(readOnly), stated, facts, set }}>
      <form id={formId} ref={formRef} onSubmit={(event: FormEvent<HTMLFormElement>) => form.onSubmit(event)} noValidate className={styles.form}>
        <input type="hidden" name="group" value={group} />
        <input type="hidden" name="version" value={doc.version} />
        <fieldset disabled={Boolean(readOnly)} className={styles.fieldset}>
          <legend className="visually-hidden">Settings</legend>
          {children}
        </fieldset>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
      </form>

      <DraftBar form={formId} version={doc.version} state={state} drafts={false} pending={form.pending} readOnly={readOnly} />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          of={{ kind: 'document', ref: documentKey }}
          outcome="The restored settings apply immediately to every page, message and order total that uses them."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key: documentKey, version: String(doc.version) },
                  onRestored: (result) => {
                    if (result.value && result.version) doc.replace(toForm(result.value), result.version)
                  },
                }
          }
        />
      </div>
    </Context.Provider>
  )
}

/** A part of the form, apart from the next by a hairline, with a heading and what it changes. */
export function Section({ id, title, description, children }: { id: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={styles.section}>
      <div className={styles.sectionHead}>
        <h2 id={id} className={styles.sectionTitle}>
          {title}
        </h2>
        {description ? <p className={styles.sectionText}>{description}</p> : null}
      </div>
      <div className={styles.sectionFields}>{children}</div>
    </section>
  )
}

export interface SettingFieldProps {
  /** The value's path ("returnDays", "promises.refundWindow"): the field's name. */
  name: string
  label: string
  hint?: ReactNode
  /** Text (default), a whole number, an amount in rupees, several lines, a date, or a date and time (IST). */
  kind?: 'text' | 'number' | 'rupees' | 'lines' | 'email' | 'tel' | 'date' | 'datetime'
  /** Characters at most (also shown in the hint by the caller). */
  maxLength?: number
  /** "days", "hours", "months": said after a number. */
  unit?: string
  optional?: boolean
  autoComplete?: string
  /** Wider than the usual short field. */
  wide?: boolean
  /** Its words may hold facts: offers the facts menu, and shows the words with their values. */
  facts?: boolean
  /** Something to show under it as it is typed (the GST state, the call link). */
  after?: ReactNode
}

/** One value as a field: its label, the problem beside it, its hint, and the pages that state it. */
export function SettingField({ name, label, hint, kind = 'text', maxLength, unit, optional, autoComplete, wide, facts, after }: SettingFieldProps) {
  const { doc, errors, set, stated, readOnly, facts: options } = useSettingsForm()
  const id = `setting-${name.replace(/\./g, '-')}`
  const value = doc.value[name] ?? ''
  const numeric = kind === 'number' || kind === 'rupees'
  const sizeClass = wide || kind === 'lines' ? styles.wide : numeric ? styles.short : styles.medium
  return (
    <div className={`${styles.field} ${sizeClass}`}>
      <Field id={id} label={label} hint={facts ? hintWithReading(hint, onTheShop(value, factReadings(options))) : hint} error={errors[name]} optional={optional}>
        {(control) =>
          kind === 'lines' ? (
            <Textarea {...control} name={name} value={value} rows={3} maxLength={maxLength} onChange={(event) => set(name, event.target.value)} />
          ) : (
            <span className={styles.control}>
              <TextInput
                {...control}
                name={name}
                value={value}
                onChange={(event) => set(name, event.target.value)}
                prefix={kind === 'rupees' ? '₹' : undefined}
                inputMode={kind === 'number' ? 'numeric' : kind === 'rupees' ? 'decimal' : kind === 'tel' ? 'tel' : kind === 'email' ? 'email' : undefined}
                type={kind === 'email' ? 'email' : kind === 'tel' ? 'tel' : kind === 'datetime' ? 'datetime-local' : kind === 'date' ? 'date' : 'text'}
                autoComplete={autoComplete ?? 'off'}
                maxLength={maxLength}
                spellCheck={numeric ? false : undefined}
              />
              {unit ? (
                <span className={styles.unit} aria-hidden="true">
                  {unit}
                </span>
              ) : null}
            </span>
          )
        }
      </Field>
      {facts && !readOnly ? (
        <div>
          <FactsMenu facts={options} target={id} />
        </div>
      ) : null}
      {after}
      <StatedLine stated={stated[name]} />
    </div>
  )
}

/** A choice among a few values (the express cut-off hour). */
export function ChoiceField({ name, label, hint, options }: { name: string; label: string; hint?: ReactNode; options: readonly { value: string; label: string }[] }) {
  const { doc, errors, set, stated } = useSettingsForm()
  const id = `setting-${name.replace(/\./g, '-')}`
  return (
    <div className={`${styles.field} ${styles.medium}`}>
      <Field id={id} label={label} hint={hint} error={errors[name]}>
        {(control) => (
          <Select {...control} name={name} value={doc.value[name] ?? ''} onChange={(event) => set(name, event.target.value)}>
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <StatedLine stated={stated[name]} />
    </div>
  )
}

/**
 * "Pages that use this value": the stored pages, stories and documents whose words use a fact that
 * follows the value, each linked to its editor. Nothing when no stored words state it.
 */
export function StatedLine({ stated }: { stated?: StatedIn }) {
  if (!stated || stated.places.length === 0) return null
  return (
    <details className={styles.stated}>
      <summary className={styles.statedSummary}>
        Pages that use this value ({stated.places.length})
      </summary>
      <p className={styles.statedText}>These pages update automatically when you save:</p>
      <ul className={styles.statedList}>
        {stated.places.map((place) => (
          <li key={place.officeHref + place.label}>
            <Link href={place.officeHref}>{place.label}</Link>
          </li>
        ))}
      </ul>
    </details>
  )
}

/**
 * A quiet line under a field, read out as it changes ("Maharashtra, code 27"). `wide` when it sits
 * among a section's fields rather than under one, so it takes the whole row.
 */
export function LiveNote({ children, tone = 'muted', wide }: { children: ReactNode; tone?: 'muted' | 'warning'; wide?: boolean }) {
  const className = [styles.note, tone === 'warning' ? styles.noteWarning : null, wide ? styles.wide : null].filter(Boolean).join(' ')
  return (
    <p className={className} aria-live="polite">
      {children}
    </p>
  )
}
