'use client'

import { createContext, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { OneSideWording, ShopState } from '@/content/types'
import type { FactOption, FactValues } from '@/lib/site/facts'
import { STATE_LABELS } from '@/lib/site/side-checks'
import { normaliseShownWhen, SHOP_STATES, shownWhenLine } from '@/lib/sides'
import type { PickedProduct } from '@/server/admin/site/products'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'
import { FactsMenu, hintWithReading, insertAtCursor, onTheShop } from '@/ui/admin/FactsMenu'
import { LinkField, addressProblem, type LinkValue } from '@/ui/admin/LinkField'
import styles from './BlockEditor.module.css'

/* ───────────────────────── What every part of the editor shares ───────────────────────── */

export interface EditorTools {
  /** The stem of every field's id in this editor (unique on the page). */
  idBase: string
  /** The form field names' prefix ("blocks"), so a problem the server returns moves focus to its field. */
  name: string
  facts: readonly FactOption[]
  values: FactValues
  paths: readonly string[]
  canUpload: boolean
  readOnly: boolean
  /** Written pages set their words in the shop face; stories set everything in the house serif (no amounts). */
  variant: 'page' | 'story'
  /** The products product sections show, by address, for their cards in the editor. */
  products: Readonly<Record<string, PickedProduct>>
  rememberProduct: (product: PickedProduct) => void
}

export const ToolsContext = createContext<EditorTools | null>(null)

export function useTools(): EditorTools {
  const tools = useContext(ToolsContext)
  if (!tools) throw new Error('BlockEditor parts are used inside BlockEditor.')
  return tools
}

/* ───────────────────────── Words, with Add link and the facts menu ───────────────────────── */

/** Fields staff have been in: Add link goes where their cursor was, else at the end of the words. */
const visited = new WeakSet<Element>()

export interface WordsFieldProps {
  id: string
  /** The form field's name (its path: "blocks.3.text"). */
  name?: string
  label: ReactNode
  hint?: ReactNode
  value: string
  onChange: (next: string) => void
  error?: string
  /** A paragraph rather than a line. */
  multiline?: boolean
  rows?: number
  max?: number
  /** Set in the house serif: amounts are not offered (it has no rupee sign). */
  serif?: boolean
  /** Links can be written in it ([words](address)): Add link is offered. */
  links?: boolean
  optional?: boolean
}

/**
 * A field of words with, under it, Add link (where links can go) and Insert a fact. Both put their
 * text at the cursor the way typing would, so the form's value follows. Words holding a fact or a
 * link say under them how the shop reads them ("On the shop: Free alterations within 14 days.").
 */
export function WordsField({ id, name, label, hint, value, onChange, error, multiline = false, rows = 4, max, serif = false, links = false, optional = false }: WordsFieldProps) {
  const tools = useTools()
  return (
    <div className={styles.words}>
      <Field id={id} label={label} hint={hintWithReading(hint, onTheShop(value, tools.values))} error={error} optional={optional}>
        {(p) =>
          multiline ? (
            <Textarea {...p} name={name} value={value} rows={rows} maxLength={max} onFocus={(e) => visited.add(e.currentTarget)} onChange={(e) => onChange(e.target.value)} />
          ) : (
            <TextInput {...p} name={name} value={value} maxLength={max} onFocus={(e) => visited.add(e.currentTarget)} onChange={(e) => onChange(e.target.value)} />
          )
        }
      </Field>
      {tools.readOnly ? null : (
        <div className={styles.tools}>
          {links ? <AddLink target={id} /> : null}
          <FactsMenu facts={tools.facts} target={id} serif={serif || tools.variant === 'story'} links={links} />
        </div>
      )}
    </div>
  )
}

/* ───────────────────────── Add link ───────────────────────── */

/**
 * "Add link": the words and the address of a link (LinkField, with the site's pages suggested and
 * checked), put into the field `target` at the cursor as [words](address). The words start as what
 * is selected in the field. A panel inside the editor's form: Enter adds the link and never sends
 * the form; Esc closes it and returns to the field.
 */
export function AddLink({ target }: { target: string }) {
  const { paths, facts } = useTools()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [link, setLink] = useState<LinkValue>({ label: '', href: '' })
  const [errors, setErrors] = useState<{ label?: string; href?: string }>({})
  const range = useRef<{ start: number; end: number } | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (open) panelRef.current?.querySelector<HTMLInputElement>('input')?.focus()
  }, [open])

  function start() {
    const element = document.getElementById(target) as HTMLInputElement | HTMLTextAreaElement | null
    const end = element?.value.length ?? 0
    const from = element && visited.has(element) ? (element.selectionStart ?? end) : end
    const to = element && visited.has(element) ? (element.selectionEnd ?? from) : from
    range.current = { start: from, end: to }
    setLink({
      label: element ? element.value.slice(from, to).trim() : '',
      href: '',
    })
    setErrors({})
    setOpen(true)
  }

  function close() {
    setOpen(false)
    window.setTimeout(() => (document.getElementById(target) ?? buttonRef.current)?.focus(), 0)
  }

  function add() {
    const label = link.label.trim()
    const href = link.href.trim()
    const problems = {
      label: label ? (/[[\]]/.test(label) ? 'Leave out square brackets.' : undefined) : 'Write the words that become the link.',
      href: href ? (addressProblem(href, paths) ?? undefined) : 'Write the address, or choose a page from the list.',
    }
    if (problems.label || problems.href) {
      setErrors(problems)
      return
    }
    const element = document.getElementById(target) as HTMLInputElement | HTMLTextAreaElement | null
    setOpen(false)
    if (!element) return
    // A link added after a word is kept apart from it by a space.
    const before = element.value.slice(0, range.current?.start ?? element.value.length)
    const space = before && !/\s$/.test(before) ? ' ' : ''
    insertAtCursor(element, `${space}[${label}](${href})`, range.current ?? undefined)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') {
      event.preventDefault()
      add()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }

  return (
    <>
      <Button ref={buttonRef} type="button" variant="text" aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => (open ? close() : start())} icon={<Icon name="plus" size={16} />}>
        Add link
      </Button>
      {open ? (
        <div id={`${id}-panel`} ref={panelRef} className={styles.panel} role="group" aria-label="Add a link" onKeyDown={onKeyDown}>
          <LinkField legend="The link" value={link} onChange={setLink} paths={paths} facts={facts} errors={errors} labelMax={80} labelHint="The words that open the link, for example Cookie settings." />
          <div className={styles.panelActions}>
            <Button type="button" variant="secondary" onClick={add}>
              Add the link
            </Button>
            <Button type="button" variant="text" onClick={close}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </>
  )
}

/* ───────────────────────── When the shop sells one side ───────────────────────── */

export interface WordingOption {
  /** "the paragraph", "the title": completes "Wording for one side of …" in the hint. */
  label: string
  value: OneSideWording | undefined
  onChange: (next: OneSideWording | undefined) => void
  /** The form field names' path ("blocks.3.oneSide"). */
  path: string
  errors?: { women?: string; men?: string }
  multiline?: boolean
  max: number
  serif?: boolean
  links?: boolean
}

export interface SideOptionsProps {
  /** Stem for the ids. */
  id: string
  /** The states it shows in (undefined: always). */
  when?: ShopState[] | undefined
  /** Leave out for words that always show (a page's description): only the one-side wording is offered. */
  onWhen?: (next: ShopState[] | undefined) => void
  whenError?: string
  /** The fields that can take their own words while one side is off. */
  wordings?: readonly WordingOption[]
  /** What it is ("this section", "this point", "this row", "this photograph"). */
  what: string
}

/** What the disclosure's button says beside its name: when it shows, and whether one-side words are written. */
function sideSummary(when: ShopState[] | undefined, wordings: readonly WordingOption[], conditional: boolean): string {
  const written = wordings.some((w) => w.value?.women || w.value?.men)
  if (!conditional) return written ? 'Own words while the shop sells one side.' : 'The same words whatever the shop sells.'
  const line = when && when.length === 0 ? 'Never shown: tick at least one.' : (shownWhenLine(when) ?? 'Always shown')
  return written ? `${line}. Own words for one side.` : `${line}.`
}

/**
 * "When the shop sells one side" (spec/SIDES.md §12.1–12.2): a disclosure with the three states
 * this shows in (all ticked by default: it always shows) and, for words, "Wording for one side",
 * the words shown instead while the shop sells only women or only men (empty keeps the main words).
 */
export function SideOptions({ id, when, onWhen, whenError, wordings = [], what }: SideOptionsProps) {
  const tools = useTools()
  const [open, setOpen] = useState(() => Boolean(whenError || wordings.some((w) => w.errors?.women || w.errors?.men)))
  const ticked = new Set<ShopState>(when ?? SHOP_STATES)
  const none = when !== undefined && when.length === 0
  const hasProblem = Boolean(whenError || none || wordings.some((w) => w.errors?.women || w.errors?.men))
  if (hasProblem && !open) setOpen(true)

  function toggle(state: ShopState, on: boolean) {
    const next = SHOP_STATES.filter((s) => (s === state ? on : ticked.has(s)))
    // All three ticked is stored as "always"; none ticked stays so, to be told to tick one.
    onWhen?.(next.length === 0 ? [] : normaliseShownWhen(next))
  }

  const setWording = (option: WordingOption, side: 'women' | 'men', text: string) => {
    const next = { ...option.value, [side]: text }
    option.onChange(next.women || next.men ? next : undefined)
  }

  // The shop sells men's shirts only (MONOCUFF.md §3) and its starting content carries no
  // condition and no one-side words, so new content has no use for them. The disclosure is
  // offered only where content stored before has one (or a problem), to read, change or clear it:
  // with one side open, a condition or a one-side version decides what the shop shows.
  const stored = when !== undefined || wordings.some((w) => w.value?.women || w.value?.men)
  if (!stored && !hasProblem) return null

  return (
    <div className={styles.sides}>
      <button type="button" className={styles.disclosure} aria-expanded={open} aria-controls={`${id}-sides`} onClick={() => setOpen(!open)}>
        <Icon name="chevron-down" size={16} className={open ? styles.chevronOpen : styles.chevron} />
        <span className={styles.disclosureName}>{onWhen ? 'When the shop sells one side' : 'Wording for one side'}</span>
        <span className={styles.disclosureLine}>{sideSummary(when, wordings, Boolean(onWhen))}</span>
      </button>
      {open ? (
        <div id={`${id}-sides`} className={styles.sidesBody}>
          {onWhen ? (
            <fieldset className={styles.states} aria-describedby={none || whenError ? `${id}-when-error` : `${id}-when-hint`}>
              <legend className={styles.statesLegend}>Show {what} when the shop sells</legend>
              <p id={`${id}-when-hint`} className={styles.hint}>
                The shop sells men only, so {what} shows while Men only is ticked.
              </p>
              {SHOP_STATES.map((state) => (
                <Checkbox
                  key={state}
                  id={`${id}-when-${state}`}
                  label={STATE_LABELS[state]}
                  checked={ticked.has(state) && !none}
                  disabled={tools.readOnly}
                  onChange={(e) => toggle(state, e.target.checked)}
                />
              ))}
              {none || whenError ? (
                <p id={`${id}-when-error`} className={styles.error} role="alert">
                  <Icon name="alert" size={16} />
                  <span>{whenError ?? 'Tick at least one: Women and men, Women only or Men only.'}</span>
                </p>
              ) : null}
            </fieldset>
          ) : null}
          {wordings.map((option, index) => (
            <fieldset key={option.path} className={styles.wording}>
              <legend className={onWhen || wordings.length > 1 ? styles.statesLegend : 'visually-hidden'}>
                Wording for one side
                {wordings.length > 1 ? `: ${option.label}` : ''}
              </legend>
              <p className={styles.hint}>Words the shop shows in place of {option.label}. Leave empty to keep the main words.</p>
              {/* The shop sells men only: the men's version is the one it shows (a women's one, if stored, never is). */}
              {(['men'] as const).map((side) => (
                <WordsField
                  key={side}
                  id={`${id}-wording-${index}-${side}`}
                  name={`${option.path}.${side}`}
                  label="Shown instead"
                  value={option.value?.[side] ?? ''}
                  onChange={(text) => setWording(option, side, text)}
                  error={option.errors?.[side]}
                  multiline={option.multiline}
                  rows={3}
                  max={option.max}
                  serif={option.serif}
                  links={option.links}
                  optional
                />
              ))}
            </fieldset>
          ))}
        </div>
      ) : null}
    </div>
  )
}
