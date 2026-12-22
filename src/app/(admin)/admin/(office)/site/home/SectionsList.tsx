'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { HomeSection } from '@/lib/site/content'
import { insertItem, moveItem, removeItem } from '@/lib/site/edit'
import { ADDED_SECTIONS_MAX, isAddedSection, newSection, SECTION_NAMES } from '@/lib/site/home'
import { AddMenu } from '@/ui/admin/BlockEditor'
import { Icon } from '@/ui/Icon'
import { Switch } from '@/ui/Switch'
import { toast } from '@/ui/Toast'
import styles from './sections.module.css'

type AddedType = 'words' | 'items'

const KINDS: readonly { type: AddedType; label: string; description: string }[] = [
  { type: 'words', label: SECTION_NAMES.words, description: 'A heading, a paragraph and links, with or without a photograph. For a festival, a collection or a notice.' },
  { type: 'items', label: SECTION_NAMES.items, description: 'Products you choose, or the newest products in a category.' },
]

export interface SectionsListProps {
  sections: readonly HomeSection[]
  /** The new sections. `order` gives, for each section now, the one it was before (-1 for a new one), so problems stay beside theirs. */
  onChange: (sections: HomeSection[], order: number[]) => void
  /** What the section shows now, beside its name ("Why choose Stitchford", "Oxford cotton"). */
  excerpt: (section: HomeSection) => string
  /** Whether a field of this section has a problem: its form then opens itself. */
  hasProblem: (section: HomeSection, index: number) => boolean
  /** The answer to the last save: after each, every section with a problem is open again. */
  answer: unknown
  /** A problem with the section itself, and with the list. */
  problems: { list?: string; at: (index: number) => string | undefined }
  /** The section's own fields. */
  render: (section: HomeSection, index: number, update: (next: HomeSection) => void) => ReactNode
  readOnly: boolean
}

/**
 * The home page's sections below its first screen, in the page's order: each shown or hidden with a
 * switch, moved up or down, and opened to change what it says. The shop's own sections always stay in
 * the list; sections staff add (up to eight) can also be removed, with Undo for a few seconds. A new
 * section opens at once; one with a problem opens itself. Every button names its section, focus stays
 * with the section that moved, and every change is announced.
 */
export function SectionsList({ sections, onChange, excerpt, hasProblem, answer, problems, render, readOnly }: SectionsListProps) {
  const id = useId()
  const listRef = useRef<HTMLOListElement>(null)
  const [keys, setKeys] = useState<number[]>(() => sections.map((_, i) => i))
  const [opened, setOpened] = useState<ReadonlySet<number>>(() => new Set())
  const [closed, setClosed] = useState<ReadonlySet<number>>(() => new Set())
  const [answered, setAnswered] = useState(answer)
  if (answered !== answer) {
    setAnswered(answer)
    setClosed(new Set())
  }
  const [said, setSaid] = useState('')
  const focusNext = useRef<{ key: number; act: string } | null>(null)
  // A version restored from outside may hold more or fewer sections.
  const rowKeys = keys.length === sections.length ? keys : sections.map((_, i) => i)
  if (rowKeys !== keys) setKeys(rowKeys)
  // The sections as they are now, for an Undo pressed after later changes.
  const latest = useRef({ sections, keys: rowKeys, onChange })
  // The highest key given on this visit: a removed section's is never given again, so its Undo finds it gone.
  const highest = useRef(-1)

  useEffect(() => {
    latest.current = { sections, keys: rowKeys, onChange }
    highest.current = Math.max(highest.current, ...rowKeys)
  })

  useEffect(() => {
    const target = focusNext.current
    if (!target) return
    focusNext.current = null
    const row = listRef.current?.querySelector<HTMLElement>(`[data-section="${target.key}"]`)
    const wanted = target.act === 'first' ? row?.querySelector<HTMLElement>('[data-body] input') : row?.querySelector<HTMLElement>(`[data-act="${target.act}"]:not(:disabled)`)
    ;(wanted ?? row?.querySelector<HTMLElement>('[data-act="toggle"]'))?.focus()
  })

  const positions = sections.map((_, i) => i)
  const nameOf = (section: HomeSection) => {
    const words = isAddedSection(section) ? section.heading.trim() : ''
    return words ? `${SECTION_NAMES[section.type]}, ${words}` : SECTION_NAMES[section.type]
  }

  function setOpen(key: number, open: boolean) {
    const without = (set: ReadonlySet<number>) => new Set([...set].filter((k) => k !== key))
    setOpened((s) => (open ? new Set([...s, key]) : without(s)))
    setClosed((s) => (open ? without(s) : new Set([...s, key])))
  }

  function show(index: number, shown: boolean) {
    setSaid(`${nameOf(sections[index]!)} ${shown ? 'shown' : 'hidden'}.`)
    onChange(
      sections.map((section, i) => (i === index ? { ...section, shown } : section)),
      positions,
    )
  }

  function move(index: number, by: -1 | 1) {
    const to = index + by
    setKeys(moveItem(rowKeys, index, to))
    focusNext.current = { key: rowKeys[index]!, act: by < 0 ? 'up' : 'down' }
    setSaid(`${nameOf(sections[index]!)} moved to position ${to + 1} of ${sections.length}.`)
    onChange(moveItem(sections, index, to), moveItem(positions, index, to))
  }

  function remove(index: number) {
    const removed = sections[index]!
    const key = rowKeys[index]!
    const name = nameOf(removed)
    const left = removeItem(rowKeys, index)
    setKeys(left)
    focusNext.current = { key: left[Math.min(index, left.length - 1)]!, act: 'toggle' }
    setSaid(`${name} removed.`)
    onChange(removeItem(sections, index), removeItem(positions, index))
    toast({
      message: `${name} removed. Publish to update the shop.`,
      action: {
        label: 'Undo',
        onClick: () => {
          // Put back where it was, into the sections as they are now (changes made since are kept).
          const now = latest.current
          if (now.keys.includes(key)) return
          setKeys(insertItem(now.keys, key, index))
          setSaid(`${name} restored.`)
          now.onChange(
            insertItem(now.sections, removed, index),
            insertItem(
              now.sections.map((_, i) => i),
              -1,
              index,
            ),
          )
        },
      },
    })
  }

  function add(type: AddedType) {
    const key = highest.current + 1
    setKeys([...rowKeys, key])
    setOpen(key, true)
    focusNext.current = { key, act: 'first' }
    setSaid(`${SECTION_NAMES[type]} added as section ${sections.length + 1} of ${sections.length + 1}.`)
    onChange([...sections, newSection(type)], [...positions, -1])
  }

  return (
    <div className={styles.editor}>
      {problems.list ? (
        <p className={styles.problem} role="alert">
          <Icon name="alert" size={16} /> {problems.list}
        </p>
      ) : null}
      <ol ref={listRef} className={styles.sections} aria-label="Sections">
        {sections.map((section, index) => {
          const key = rowKeys[index]!
          const own = problems.at(index)
          const flagged = Boolean(own) || hasProblem(section, index)
          // Someone who can only read finds every section open: nothing in the form can be pressed.
          const open = readOnly || opened.has(key) || (flagged && !closed.has(key))
          const name = nameOf(section)
          const words = excerpt(section)
          const bodyId = `${id}-body-${key}`
          return (
            <li key={key} data-section={key} className={styles.section}>
              <div className={styles.head}>
                <button type="button" data-act="toggle" className={styles.toggle} aria-expanded={open} aria-controls={open ? bodyId : undefined} onClick={() => setOpen(key, !open)}>
                  <Icon name="chevron-down" size={16} className={open ? styles.chevronOpen : styles.chevron} />
                  <span className={styles.names}>
                    <span className={styles.name}>{SECTION_NAMES[section.type]}</span>
                    {words ? <span className={styles.excerpt}>{words}</span> : null}
                    {flagged ? (
                      <span className={styles.flag}>
                        <Icon name="alert" size={16} /> Needs attention
                      </span>
                    ) : null}
                  </span>
                </button>
                <div className={styles.controls}>
                  <Switch
                    checked={section.shown}
                    onChange={(shown) => show(index, shown)}
                    label={
                      <>
                        Show<span className="visually-hidden"> {name}</span>
                      </>
                    }
                    className={styles.show}
                  />
                  {readOnly ? null : (
                    <>
                      <button type="button" className={styles.control} data-act="up" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move ${name} up`}>
                        <Icon name="chevron-down" size={16} className={styles.up} />
                        <span aria-hidden="true">Up</span>
                      </button>
                      <button type="button" className={styles.control} data-act="down" disabled={index === sections.length - 1} onClick={() => move(index, 1)} aria-label={`Move ${name} down`}>
                        <Icon name="chevron-down" size={16} />
                        <span aria-hidden="true">Down</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
              {open ? (
                <div id={bodyId} data-body className={styles.body}>
                  {own ? (
                    <p className={styles.problem} role="alert">
                      <Icon name="alert" size={16} /> {own}
                    </p>
                  ) : null}
                  {render(section, index, (next) =>
                    onChange(
                      sections.map((s, i) => (i === index ? next : s)),
                      positions,
                    ),
                  )}
                  {isAddedSection(section) && !readOnly ? (
                    <div>
                      <button type="button" className={`${styles.control} ${styles.remove}`} onClick={() => remove(index)} aria-label={`Remove ${name}`}>
                        <Icon name="close" size={16} />
                        <span aria-hidden="true">Remove section</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          )
        })}
      </ol>
      {readOnly ? null : (
        <AddMenu
          label="Add section"
          kinds={KINDS}
          onAdd={add}
          end
          full={sections.filter(isAddedSection).length >= ADDED_SECTIONS_MAX ? `You can add up to ${ADDED_SECTIONS_MAX} sections. Remove one to add another.` : undefined}
        />
      )}
      <p className="visually-hidden" aria-live="polite">
        {said}
      </p>
    </div>
  )
}
