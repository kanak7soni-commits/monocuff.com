'use client'

import Link from 'next/link'
import { useId, useRef, useState, type ReactNode } from 'react'
import { headlineWords, JOURNAL_BAND_SIZE, journalBand, splitHeadline } from '@/lib/site/home'
import type { Side } from '@/lib/sides'
import type { StoryChoice } from '@/server/admin/site/home-editors'
import { RepeatList } from '@/ui/admin/RepeatList'
import { ChalkUnderline } from '@/ui/ChalkUnderline'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Select } from '@/ui/Select'
import styles from './editor.module.css'

/*
 * The pieces the home pages' and collections' editors share (Site, Home pages; Site, Collections):
 * a part of the page with its heading, the quiet line for a band edited elsewhere, the
 * "While the shop sells women only" disclosure, the chalk-marked word, the journal band's stories
 * and a search result's likeness.
 */

/**
 * Tells the DraftBar that the form changed (it listens for typing, and for this event): for changes
 * made without typing (a product picked, a row moved, a crop chosen, a switch turned).
 */
export function markEdited(formId: string): void {
  document.getElementById(formId)?.dispatchEvent(new Event('site-edit'))
}

/** A part of the page, in the order the shop shows it: a hairline above, its heading and what it does. */
export function Part({ id, title, hint, children }: { id: string; title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.part} aria-labelledby={id}>
      <div className={styles.partHead}>
        <h2 id={id} className={styles.partTitle}>
          {title}
        </h2>
        {hint ? <p className={styles.partHint}>{hint}</p> : null}
      </div>
      {children}
    </section>
  )
}

/** A band of the page that is not changed here: where it comes from, in its place in the page's order. */
export function Between({ name, children }: { name: string; children: ReactNode }) {
  return (
    <p className={styles.between}>
      <Icon name="arrow-right" size={16} />
      <span>
        <strong>{name}</strong> {children}
      </span>
    </p>
  )
}

/**
 * "While the shop sells women only": words or a link used instead of the main ones while the shop
 * sells only this side (spec/SIDES.md §5). A home page shows only while its own side is open, so
 * only that side's version is offered. Opens itself when it holds words or a problem.
 */
export function OneSideDisclosure({ side, what, written, problem, children }: { side: Side; what: string; written: boolean; problem?: boolean; children: ReactNode }) {
  const id = useId()
  const [open, setOpen] = useState(written || Boolean(problem))
  if (problem && !open) setOpen(true)
  const only = side === 'men' ? 'men only' : 'women only'
  return (
    <div className={styles.oneSide}>
      <button type="button" className={styles.disclosure} aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen(!open)}>
        <Icon name="chevron-down" size={16} className={open ? styles.chevronOpen : styles.chevron} />
        <span className={styles.disclosureName}>While the shop sells {only}</span>
        <span className={styles.disclosureLine}>{written ? `Own ${what} while the shop sells ${only}.` : `The same ${what} whatever the shop sells.`}</span>
      </button>
      {open ? (
        <div id={`${id}-body`} className={styles.oneSideBody}>
          {children}
        </div>
      ) : null}
    </div>
  )
}

/**
 * The word of the headline with the tailor's chalk mark: one of the headline's words, chosen as a
 * radio button (arrow keys move between them), with the headline drawn as the shop marks it.
 */
export function ChalkChoice({ text, value, onChange, error, disabled }: { text: string; value: string; onChange: (word: string) => void; error?: string; disabled?: boolean }) {
  const id = useId()
  const words = headlineWords(text)
  const missing = value && !words.includes(value)
  const problem = error ?? (missing ? `“${value}” is no longer in the headline. Choose the word to mark again.` : !value ? 'Choose the word the chalk mark goes under.' : undefined)
  return (
    <fieldset className={styles.chalk} aria-describedby={problem ? `${id}-problem` : `${id}-hint`}>
      <legend className={styles.chalkLegend}>The word with the chalk mark</legend>
      <p id={`${id}-hint`} className={styles.note}>
        The tailor’s chalk line goes under one word of the headline.
      </p>
      <div className={styles.words}>
        {words.map((word) => (
          <label key={word} className={styles.word}>
            <input type="radio" name={`${id}-chalk`} value={word} checked={value === word} disabled={disabled} onChange={() => onChange(word)} />
            {word}
          </label>
        ))}
      </div>
      {problem ? (
        <p id={`${id}-problem`} className={styles.problem} role="alert">
          <Icon name="alert" size={16} /> {problem}
        </p>
      ) : null}
    </fieldset>
  )
}

/** The headline as the shop sets it, its chosen word with the shop's own chalk mark. */
export function HeadlinePreview({ text, chalk }: { text: string; chalk: string }) {
  const parts = splitHeadline(text, chalk)
  return (
    <p className={styles.preview} aria-hidden="true">
      {parts ? (
        <>
          {parts.before}
          <ChalkUnderline>{parts.word}</ChalkUnderline>
          {parts.after}
        </>
      ) : (
        text
      )}
    </p>
  )
}

/** "“A” leads, then “B”, “C” and “D”." */
function bandSentence(lead: StoryChoice | null, rows: readonly StoryChoice[]): string {
  if (!lead) return 'The band is left out: there is no story on the journal.'
  const quoted = rows.map((s) => `“${s.title}”`)
  const rest = quoted.length === 0 ? ', across the band' : `, then ${quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}`}`
  return `On the shop now: “${lead.title}” leads${rest}.`
}

/**
 * Which stories the journal band shows: "The newest four" (the newest story for this side, or for
 * both, leads) or chosen stories, up to four, in order. The stories offered are those on the journal
 * now; the line under the choice says what the band will show, worked out as the shop does.
 */
export function JournalPicks({ side, value, onChange, stories, errors, disabled }: { side: Side; value: readonly string[]; onChange: (slugs: string[], order: number[]) => void; stories: readonly StoryChoice[]; errors: Record<string, string>; disabled?: boolean }) {
  const id = useId()
  const remembered = useRef<string[]>([])
  const choosing = value.length > 0
  const { lead, rows } = journalBand(value, stories, side)
  const titleOf = (slug: string) => stories.find((s) => s.slug === slug)?.title ?? slug
  const listError = errors.journal

  function choose(next: boolean) {
    if (next === choosing) return
    if (next) {
      // Start from what the band shows now, so the order can simply be changed.
      const start = remembered.current.length ? remembered.current : [lead, ...rows].filter((s): s is StoryChoice => Boolean(s)).map((s) => s.slug)
      onChange(start, start.map(() => -1))
    } else {
      remembered.current = [...value]
      onChange([], [])
    }
  }

  return (
    <div className={styles.group}>
      <fieldset className={styles.choices}>
        <legend className={styles.chalkLegend}>Stories in the band</legend>
        <label className={styles.choice}>
          <input type="radio" name={`${id}-mode`} checked={!choosing} disabled={disabled} onChange={() => choose(false)} />
          <span className={styles.choiceText}>
            <span>The newest four</span>
            <span className={styles.choiceHint}>The newest story for {side === 'men' ? 'men' : 'women'} or for both leads, then the next three. New stories take their place as they are published.</span>
          </span>
        </label>
        <label className={styles.choice}>
          <input type="radio" name={`${id}-mode`} checked={choosing} disabled={disabled || stories.length === 0} onChange={() => choose(true)} />
          <span className={styles.choiceText}>
            <span>Choose the stories</span>
            <span className={styles.choiceHint}>Up to four, in order: the first leads. A story taken off the journal is skipped, and the newest stories fill the band to four.</span>
          </span>
        </label>
      </fieldset>
      {choosing ? (
        <RepeatList<string>
          legend="Chosen stories"
          items={value}
          onChange={onChange}
          itemLabel={(slug, index) => (slug ? titleOf(slug) : `Story ${index + 1}`)}
          newItem={() => stories.find((s) => !value.includes(s.slug))?.slug ?? ''}
          addLabel="Add a story"
          max={Math.min(JOURNAL_BAND_SIZE, stories.length)}
          min={1}
          error={listError}
          render={(slug, index, update) => (
            <Field id={`${id}-story-${index}`} label={index === 0 ? 'Leads the band' : `Story ${index + 1}`} error={errors[`journal.${index}`]}>
              {(p) => (
                <Select {...p} value={slug} onChange={(e) => update(e.target.value)}>
                  {stories.some((s) => s.slug === slug) ? null : <option value={slug}>{slug ? `${slug} (not on the journal)` : 'Choose a story'}</option>}
                  {stories.map((s) => (
                    <option key={s.slug} value={s.slug} disabled={s.slug !== slug && value.includes(s.slug)}>
                      {s.title}
                      {s.side === 'both' ? '' : s.side === 'men' ? ' (Men’s journal)' : ' (Women’s journal)'}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
        />
      ) : null}
      <p className={styles.shows} aria-live="polite">
        {bandSentence(lead, rows)}
      </p>
    </div>
  )
}

/** How the page may look in a search result: its title with the store's name, its address and description. */
export function SearchPreview({ title, address, description }: { title: string; address: string; description: string }) {
  return (
    <div className={styles.search} aria-hidden="true">
      <span className={styles.searchTitle}>{title}</span>
      <span className={styles.searchAddress}>{address}</span>
      <span>{description}</span>
    </div>
  )
}

/** A link to another editor, opened in this tab (the DraftBar warns first when something is not saved). */
export function EditorLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href}>{children}</Link>
}
