'use client'

import { createContext, useContext, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { linkWritten } from '@/content/text'
import type { OneSideWording, ShopState } from '@/content/types'
import { markedWords } from '@/lib/site/block-editing'
import { offeredIn, type FactOption, type FactValues } from '@/lib/site/facts'
import { tidyHref } from '@/lib/site/fields'
import { STATE_LABELS } from '@/lib/site/side-checks'
import { normaliseShownWhen, SHOP_STATES, shownWhenLine } from '@/lib/sides'
import type { LinkChoice } from '@/lib/site/links'
import type { PickedProduct } from '@/server/admin/site/products'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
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
  linkChoices: readonly LinkChoice[]
  canUpload: boolean
  readOnly: boolean
  /** Written pages set their words in the shop face; stories set everything in the house face. */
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
  /** Links, bold and italic can be written in it: Add link, Bold and Italic are offered. */
  links?: boolean
  optional?: boolean
  /** What the shop says while the field is empty, shown in it in grey. */
  placeholder?: string
}

/**
 * A field of words with, under it, Add link, Bold and Italic (where they can go) and Insert from
 * Settings. Each puts its text at the cursor the way typing would, so the form's value follows. Words holding a fact or a
 * link say under them how the shop reads them ("On the shop: Free returns within 15 days.").
 */
export function WordsField({ id, name, label, hint, value, onChange, error, multiline = false, rows = 4, max, links = false, optional = false, placeholder }: WordsFieldProps) {
  const tools = useTools()
  return (
    <div className={styles.words}>
      <Field id={id} label={label} hint={hintWithReading(hint, onTheShop(value, tools.values, offeredIn(tools.facts)))} error={error} optional={optional}>
        {(p) =>
          multiline ? (
            <Textarea {...p} name={name} value={value} rows={rows} maxLength={max} onFocus={(e) => visited.add(e.currentTarget)} onChange={(e) => onChange(e.target.value)} />
          ) : (
            <TextInput {...p} name={name} value={value} maxLength={max} placeholder={placeholder} onFocus={(e) => visited.add(e.currentTarget)} onChange={(e) => onChange(e.target.value)} />
          )
        }
      </Field>
      {tools.readOnly ? null : (
        <div className={styles.tools}>
          {links ? (
            <>
              <AddLink target={id} />
              <MarkButton target={id} mark="**" label="Bold" />
              <MarkButton target={id} mark="_" label="Italic" />
            </>
          ) : null}
          <FactsMenu facts={tools.facts} target={id} links={links} />
        </div>
      )}
    </div>
  )
}

/* ───────────────────────── Bold and italic ───────────────────────── */

/**
 * "Bold" and "Italic": the words highlighted in the field `target`, or the word the cursor is in, set
 * between marks (**words**, _words_) the shop draws as bold or italic; pressed again, the marks go.
 */
function MarkButton({ target, mark, label }: { target: string; mark: '**' | '_'; label: string }) {
  function apply() {
    const element = document.getElementById(target) as HTMLInputElement | HTMLTextAreaElement | null
    if (!element) return
    const text = element.value
    const at = visited.has(element) ? { start: element.selectionStart ?? text.length, end: element.selectionEnd ?? text.length } : { start: text.length, end: text.length }
    const { from, to, words } = markedWords(text, at.start, at.end, mark)
    insertAtCursor(element, words, { start: from, end: to })
    // The words stay highlighted, so the button takes the marks off again.
    if (words.startsWith(mark)) element.setSelectionRange(from + mark.length, from + words.length - mark.length)
    else element.setSelectionRange(from, from + words.length)
  }
  return (
    <Button type="button" variant="text" onClick={apply}>
      {label}
    </Button>
  )
}

/* ───────────────────────── Add link ───────────────────────── */

const LINK_TEXT_MAX = 80

function linkTextProblem(text: string): string | undefined {
  if (!text) return 'Enter the link text.'
  if (/[[\]]/.test(text)) return 'Square brackets cannot be used in link text.'
  return text.length > LINK_TEXT_MAX ? `Keep the link text to ${LINK_TEXT_MAX} characters.` : undefined
}

/**
 * "Add link": the words and the address of a link (LinkField, with the site's pages suggested and
 * checked), put into the field `target` at the cursor as [words](address). The words start as what
 * is selected in the field. A panel inside the editor's form: Enter adds the link and never sends
 * the form; Esc closes it and returns to the field.
 */
export function AddLink({ target }: { target: string }) {
  const { linkChoices, facts } = useTools()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [link, setLink] = useState<LinkValue>({ label: '', href: '' })
  const [errors, setErrors] = useState<{ label?: string; href?: string }>({})
  const range = useRef<{ start: number; end: number } | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const focus = useFocusOnceDrawn()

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
    focus(() => panelRef.current?.querySelector('input'))
  }

  function close() {
    setOpen(false)
    window.setTimeout(() => (document.getElementById(target) ?? buttonRef.current)?.focus(), 0)
  }

  function add() {
    const label = link.label.trim()
    const href = tidyHref(link.href)
    const problems = {
      label: linkTextProblem(label),
      href: href ? (addressProblem(href, linkChoices) ?? undefined) : 'Enter an address, or choose a page from the list.',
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
    insertAtCursor(element, `${space}${linkWritten(label, href)}`, range.current ?? undefined)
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
        <div id={`${id}-panel`} ref={panelRef} className={styles.panel} role="group" aria-label="Add link" onKeyDown={onKeyDown}>
          <LinkField legend="Link" value={link} onChange={setLink} linkChoices={linkChoices} facts={facts} errors={errors} labelMax={LINK_TEXT_MAX} labelHint="For example our size guide." />
          <div className={styles.panelActions}>
            <Button type="button" variant="secondary" onClick={add}>
              Insert link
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

/* ───────────────────────── Visibility and replacement text ───────────────────────── */

export interface WordingOption {
  /** "the paragraph", "the title": completes "Shown instead of …" in the hint. */
  label: string
  value: OneSideWording | undefined
  onChange: (next: OneSideWording | undefined) => void
  /** The form field names' path ("blocks.3.oneSide"). */
  path: string
  errors?: { women?: string; men?: string }
  multiline?: boolean
  max: number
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
  if (!conditional) return written ? 'Replacement text added.' : 'Uses the main text.'
  const line = when && when.length === 0 ? 'Never shown. Choose at least one option.' : (shownWhenLine(when) ?? 'Always shown')
  return written ? `${line}. Replacement text added.` : `${line}.`
}

/**
 * "Visibility" (spec/SIDES.md §12.1–12.2): a disclosure with the three states
 * this shows in (all ticked by default: it always shows) and, for words, "Replacement text",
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

  // The shop sells men's clothing only (STITCHFORD.md §3) and its starting content carries no
  // condition and no one-side words, so new content has no use for them. The disclosure is
  // offered only where content stored before has one (or a problem), to read, change or clear it:
  // with one side open, a condition or a one-side version decides what the shop shows.
  const stored = when !== undefined || wordings.some((w) => w.value?.women || w.value?.men)
  if (!stored && !hasProblem) return null

  return (
    <div className={styles.sides}>
      <button type="button" className={styles.disclosure} aria-expanded={open} aria-controls={`${id}-sides`} onClick={() => setOpen(!open)}>
        <Icon name="chevron-down" size={16} className={open ? styles.chevronOpen : styles.chevron} />
        <span className={styles.disclosureName}>{onWhen ? 'Visibility' : 'Replacement text'}</span>
        <span className={styles.disclosureLine}>{sideSummary(when, wordings, Boolean(onWhen))}</span>
      </button>
      {open ? (
        <div id={`${id}-sides`} className={styles.sidesBody}>
          {onWhen ? (
            <fieldset className={styles.states} aria-describedby={none || whenError ? `${id}-when-error` : `${id}-when-hint`}>
              <legend className={styles.statesLegend}>Show {what} when the shop sells</legend>
              <p id={`${id}-when-hint`} className={styles.hint}>
                The shop sells men’s clothing only, so {what} is shown while Men only is ticked.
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
                  <span>{whenError ?? 'Choose at least one: Women and men, Women only or Men only.'}</span>
                </p>
              ) : null}
            </fieldset>
          ) : null}
          {wordings.map((option, index) => (
            <fieldset key={option.path} className={styles.wording}>
              <legend className={onWhen || wordings.length > 1 ? styles.statesLegend : 'visually-hidden'}>
                Replacement text
                {wordings.length > 1 ? `: ${option.label}` : ''}
              </legend>
              <p className={styles.hint}>Shown instead of {option.label} while the shop sells men’s clothing only. Leave blank to use the main text.</p>
              {/* The shop sells men only: the men's version is the one it shows (a women's one, if stored, never is). */}
              {(['men'] as const).map((side) => (
                <WordsField
                  key={side}
                  id={`${id}-wording-${index}-${side}`}
                  name={`${option.path}.${side}`}
                  label="Replacement text"
                  value={option.value?.[side] ?? ''}
                  onChange={(text) => setWording(option, side, text)}
                  error={option.errors?.[side]}
                  multiline={option.multiline}
                  rows={3}
                  max={option.max}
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
