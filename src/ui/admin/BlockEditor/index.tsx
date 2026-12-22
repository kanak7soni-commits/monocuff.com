'use client'

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Block } from '@/content/types'
import { BLOCK_KINDS, blockExcerpt, blockName, blockWhenLine, copyBlock, newBlock, type BlockType } from '@/lib/site/block-editing'
import { BLOCK_LABELS } from '@/lib/site/content'
import { checkCopy, type CopyIssue } from '@/lib/site/copy-checks'
import { blockFields } from '@/lib/site/copy-fields'
import { getIn, insertItem, moveItem, removeItem } from '@/lib/site/edit'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import { sideNotes } from '@/lib/site/side-checks'
import { siteIndexOf, type LinkChoice } from '@/lib/site/links'
import type { PickedProduct } from '@/server/admin/site/products'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Select } from '@/ui/Select'
import { toast } from '@/ui/Toast'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { AddMenu } from './AddMenu'
import { ToolsContext, type EditorTools } from './parts'
import { SectionForm } from './SectionForm'
import styles from './BlockEditor.module.css'

export { AddMenu } from './AddMenu'
export { figureFrom } from './SectionForm'
export { WordsField, SideOptions, AddLink, ToolsContext } from './parts'

export interface BlockEditorProps {
  /** The list's heading ("Sections"). */
  legend?: string
  /** A line under it (what the sections are on the shop). */
  hint?: ReactNode
  blocks: readonly Block[]
  /**
   * The new sections. `order` gives, for each section now, the section it was before (-1 for a new
   * one), so the editor around it can keep the server's problems beside the sections they were
   * about (`errorsAfterReorder(errors, 'blocks', order)` in src/lib/site/edit.ts).
   */
  onChange: (blocks: Block[], order: number[]) => void
  /** The problems the server returned for the whole form, by path ("blocks.3.text"). */
  errors?: Readonly<Record<string, string>>
  /** The path of the sections in the document, and their fields' names' prefix ("blocks"). */
  name?: string
  /** Written pages (shop face, size charts offered) or journal stories (house face). */
  variant: 'page' | 'story'
  /** Every fact with its value now (editorContext().facts). */
  facts: readonly FactOption[]
  /** What a link can open, by name (editorContext().linkChoices). */
  linkChoices: readonly LinkChoice[]
  /** The products the sections show, by address (pickedProducts on the server). */
  products?: Readonly<Record<string, PickedProduct>>
  /** Managers and owners can upload photographs in place. */
  canUpload: boolean
  /** Someone who can read but not change it: every field shown, nothing can be changed. */
  readOnly?: boolean
}

/** A key no section has yet. */
const freshKey = (keys: readonly number[]) => Math.max(-1, ...keys) + 1

/** The rows' keys for these sections (placeholders while the keys catch up with a change from outside). */
const rowKeysOf = (keys: readonly number[], blocks: readonly Block[]) => (keys.length === blocks.length ? [...keys] : blocks.map((_, i) => keys[i] ?? -1 - i))

/** The problems and notes under one section, with its path taken off ("text", "items.2"). */
function under(issues: readonly CopyIssue[], at: string): CopyIssue[] {
  return issues.flatMap((issue) => (issue.path === at ? [{ ...issue, path: '' }] : issue.path.startsWith(`${at}.`) ? [{ ...issue, path: issue.path.slice(at.length + 1) }] : []))
}

/** What each part of a section is called, for its notes and problems. */
function partLabel(path: string): string {
  const parts = path.split('.')
  const last = parts.at(-1) ?? ''
  const side = last === 'women' ? ', women only' : last === 'men' ? ', men only' : ''
  const number = (name: string) => {
    const at = parts.indexOf(name)
    return at >= 0 && /^\d+$/.test(parts[at + 1] ?? '') ? Number(parts[at + 1]) + 1 : null
  }
  if (path === '') return 'Section'
  if (parts[0] === 'items') return `${parts[2] === 'question' ? 'Question' : parts[2] === 'answer' ? 'Answer' : parts[2] === 'term' ? 'Term' : 'Point'} ${number('items')}${side}`
  if (parts[0] === 'rows') return `Row ${number('rows')}`
  if (parts[0] === 'head') return `Column ${number('head')} heading`
  if (parts[0] === 'slugs' && number('slugs')) return `Product ${number('slugs')}`
  if (parts[0] === 'images') return `Photograph ${number('images')}`
  const names: Record<string, string> = {
    text: 'Text',
    oneSide: 'Replacement text',
    id: 'Heading link',
    caption: 'Caption',
    title: 'Title',
    titleOneSide: 'Replacement title',
    captionOneSide: 'Replacement caption',
    alt: 'Description of the photograph',
    src: 'Photograph',
    cite: 'Attribution',
    slug: 'Product',
    slugs: 'Products',
    collection: 'Collection',
    count: 'Number of products',
    label: 'Link text',
    href: 'Link',
  }
  return `${names[parts[0]!] ?? 'Section'}${side}`
}

/** What a field of the sections is called outside their editor ("Section 2, Photograph: description of the photograph"), by its path ("blocks.1.alt"). */
export function sectionFieldLabel(blocks: readonly Block[], path: string, name = 'blocks'): string | null {
  const [, index, rest = ''] = new RegExp(`^${name}\\.(\\d+)(?:\\.(.+))?$`).exec(path) ?? []
  const block = index === undefined ? undefined : blocks[Number(index)]
  if (!block) return null
  const part = rest ? partLabel(rest) : 'Section'
  const where = `Section ${Number(index) + 1}, ${BLOCK_LABELS[block.type]}`
  return part === 'Section' || part === 'Text' ? where : `${where}: ${part.charAt(0).toLowerCase()}${part.slice(1)}`
}

/**
 * The sections of a written page or a journal story (the block model of src/content/types.ts):
 * each listed by its kind and first words, opened to edit with its own form, moved up or down or to
 * a chosen position, duplicated, removed (with Undo for a few seconds), and added from a plain menu at the end or below the
 * section being edited. Every form has Add link ([words](address) with the site's pages
 * suggested), the facts menu, "Visibility", and live checks: what would stop
 * saving and the house-style notes, under the section they are about. Sections with a problem the
 * server found open themselves. Keyboard and screen-reader friendly: every button names its section,
 * focus stays with the section that moved, and every change is announced.
 */
export function BlockEditor({
  legend = 'Sections',
  hint,
  blocks,
  onChange,
  errors = {},
  name = 'blocks',
  variant,
  facts,
  linkChoices,
  products: initialProducts = {},
  canUpload,
  readOnly = false,
}: BlockEditorProps) {
  const idBase = useId()
  const listRef = useRef<HTMLOListElement>(null)
  const [keys, setKeys] = useState<number[]>(() => blocks.map((_, i) => i))
  // Sections opened and closed by hand (an empty one, as on a new page, starts open); sections added in this visit (their heading's address follows its words).
  const [opened, setOpened] = useState<Set<number>>(() => new Set(blocks.flatMap((block, i) => (blockExcerpt(block) ? [] : [i]))))
  const [closed, setClosed] = useState<Set<number>>(() => new Set())
  const [fresh, setFresh] = useState<Set<number>>(() => new Set())
  // The products chosen on this visit; the others come with the page, and again after a version is restored.
  const [chosen, setChosen] = useState<Record<string, PickedProduct>>({})
  const products = { ...initialProducts, ...chosen }
  const [said, setSaid] = useState('')
  const focusNext = useRef<{ key: number; act: string } | 'add' | null>(null)
  if (keys.length !== blocks.length) setKeys(blocks.map((_, i) => keys[i] ?? freshKey(keys) + i))
  const rowKeys = rowKeysOf(keys, blocks)

  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const report = useMemo(() => checkCopy(blockFields(blocks, name), { facts: values, sitePaths: siteIndexOf(linkChoices) }), [blocks, name, values, linkChoices])
  const sides = useMemo(() => sideNotes(blocks, name), [blocks, name])
  const productName = (slug: string) => products[slug]?.name
  // What staff read in the list and in buttons: the words with their facts filled in ("within 30 days"), links as their words.
  const fill = (text: string) => withFacts(text, values)
  const label = (block: Block, index: number) => blockName(block, index, productName, fill)
  // The sections as they are now, for an Undo pressed after later changes.
  const latest = useRef({ blocks, keys: rowKeysOf(keys, blocks), onChange })
  // The highest key given on this visit: a removed section's is never given again, so its Undo finds it gone.
  const highest = useRef(-1)

  const tools: EditorTools = {
    idBase,
    name,
    facts,
    values,
    linkChoices,
    canUpload,
    readOnly,
    variant,
    products,
    rememberProduct: (product) => setChosen((current) => ({ ...current, [product.slug]: product })),
  }

  useEffect(() => {
    latest.current = { blocks, keys: rowKeys, onChange }
    highest.current = Math.max(highest.current, ...rowKeys)
  })

  useEffect(() => {
    const target = focusNext.current
    if (!target) return
    focusNext.current = null
    const list = listRef.current
    if (!list) return
    if (target === 'add') {
      list.parentElement?.querySelector<HTMLElement>('[data-add="end"]')?.focus()
      return
    }
    const row = list.querySelector<HTMLElement>(`[data-section="${target.key}"]`)
    if (!row) return
    // A fresh section's first field or chooser: not a disabled control, nor a list's own Move and
    // Remove buttons (a gallery's first photograph cannot move up, so that button cannot take focus).
    const wanted =
      target.act === 'first'
        ? Array.from(row.querySelectorAll<HTMLElement>('[data-body] input:not([type="hidden"]), [data-body] textarea, [data-body] select, [data-body] button')).find(
            (element) => !element.matches(':disabled') && !element.hasAttribute('data-act'),
          )
        : row.querySelector<HTMLElement>(`[data-act="${target.act}"]:not(:disabled)`)
    ;(wanted ?? row.querySelector<HTMLElement>('[data-act="toggle"]'))?.focus()
  })

  const sectionErrors = (index: number) => {
    const out: Record<string, string> = {}
    const at = `${name}.${index}`
    for (const [path, message] of Object.entries(errors)) {
      if (path === at) out[''] = message
      else if (path.startsWith(`${at}.`)) out[path.slice(at.length + 1)] = message
    }
    return out
  }

  function setOpen(key: number, open: boolean) {
    setOpened((s) => {
      const next = new Set(s)
      if (open) next.add(key)
      else next.delete(key)
      return next
    })
    setClosed((s) => {
      const next = new Set(s)
      if (open) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function move(index: number, to: number, act: 'up' | 'down' | 'move') {
    if (to < 0 || to >= blocks.length || to === index) return
    const order = moveItem(
      blocks.map((_, i) => i),
      index,
      to,
    )
    setKeys(moveItem(rowKeys, index, to))
    focusNext.current = { key: rowKeys[index]!, act }
    setSaid(`${label(blocks[index]!, index)} moved to position ${to + 1} of ${blocks.length}.`)
    onChange(moveItem(blocks, index, to), order)
  }

  function remove(index: number) {
    const removed = blocks[index]!
    const removedKey = rowKeys[index]!
    const removedName = label(blocks[index]!, index)
    const order = removeItem(
      blocks.map((_, i) => i),
      index,
    )
    const keysAfter = removeItem(rowKeys, index)
    setKeys(keysAfter)
    const neighbour = keysAfter[Math.min(index, keysAfter.length - 1)]
    focusNext.current = neighbour === undefined ? 'add' : { key: neighbour, act: 'toggle' }
    setSaid(`${removedName} removed.`)
    onChange(removeItem(blocks, index), order)
    toast({
      message: `${removedName} removed. Publish to update the shop.`,
      action: {
        label: 'Undo',
        onClick: () => {
          // Put back where it was, into the sections as they are now (changes made since are kept).
          const now = latest.current
          if (now.keys.includes(removedKey)) return
          const at = Math.min(index, now.blocks.length)
          setKeys(insertItem(now.keys, removedKey, at))
          setSaid(`${removedName} restored.`)
          now.onChange(
            insertItem(now.blocks, removed, at),
            insertItem(
              now.blocks.map((_, i) => i),
              -1,
              at,
            ),
          )
        },
      },
    })
  }

  /** A copy below the section. A heading's link address must be its own, so the copy's is left to follow its words. */
  function duplicate(index: number) {
    const block = copyBlock(blocks, index)
    insert(block, index + 1, `${label(blocks[index]!, index)} duplicated as section ${index + 2} of ${blocks.length + 1}.`)
  }

  function add(type: BlockType, at: number) {
    insert(newBlock(type), at, `${BLOCK_LABELS[type]} added as section ${at + 1} of ${blocks.length + 1}.`)
  }

  function insert(block: Block, at: number, announced: string) {
    const key = highest.current + 1
    setKeys(insertItem(rowKeys, key, at))
    setFresh((s) => new Set(s).add(key))
    setOpen(key, true)
    focusNext.current = { key, act: 'first' }
    setSaid(announced)
    const order = insertItem(
      blocks.map((_, i) => i),
      -1,
      at,
    )
    onChange(insertItem(blocks, block, at), order)
  }

  const kinds = BLOCK_KINDS.filter((kind) => variant === 'page' || kind.type !== 'sizeChart')

  return (
    <ToolsContext.Provider value={tools}>
      <section className={styles.editor} aria-labelledby={`${idBase}-legend`}>
        <h2 id={`${idBase}-legend`} className={styles.legend}>
          {legend}
        </h2>
        {hint ? <p className={styles.hint}>{hint}</p> : null}
        {errors[name] ? (
          <p className={styles.error} role="alert">
            <Icon name="alert" size={16} />
            <span>{errors[name]}</span>
          </p>
        ) : null}
        {blocks.length === 0 ? <p className={styles.hint}>No sections yet.</p> : null}
        <ol ref={listRef} className={styles.sections}>
          {blocks.map((block, index) => {
            const key = rowKeys[index]!
            const own = sectionErrors(index)
            const at = `${name}.${index}`
            const live = under(report.problems, at).filter((p) => {
              // A problem the server already shows beside its field, or with an empty field (the schema says what to fill in), is not repeated.
              if (own[p.path]) return false
              const value = getIn(block, p.path)
              return !(typeof value === 'string' && !value.trim())
            })
            const notes = [...under(report.notes, at), ...under(sides, at)]
            const flagged = Object.keys(own).length > 0 || live.length > 0
            const open = opened.has(key) || (Object.keys(own).length > 0 && !closed.has(key))
            const sectionName = label(block, index)
            const whenLine = blockWhenLine(block)
            const excerpt = blockExcerpt(block, productName, fill)
            const bodyId = `${idBase}-body-${key}`
            return (
              <li key={key} data-section={key} className={styles.section}>
                <div className={styles.sectionHead}>
                  <span className={styles.position}>
                    <span className="num">{index + 1}</span>
                    <span className="visually-hidden"> of {blocks.length}</span>
                  </span>
                  <button type="button" data-act="toggle" className={styles.toggle} aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(key, !open)}>
                    <span className={styles.kind}>{BLOCK_LABELS[block.type]}</span>
                    <span className={excerpt ? styles.excerpt : `${styles.excerpt} ${styles.empty}`}>{excerpt || 'Empty'}</span>
                    {whenLine ? <span className={styles.when}>{whenLine}</span> : null}
                    {flagged ? (
                      <span className={styles.flag}>
                        <Icon name="alert" size={16} />
                        Needs attention
                      </span>
                    ) : null}
                    <span className="visually-hidden">{open ? ', open' : ', closed'}</span>
                  </button>
                  {readOnly ? null : (
                    <span className={styles.controls}>
                      <button type="button" className={styles.control} data-act="up" disabled={index === 0} onClick={() => move(index, index - 1, 'up')} aria-label={`Move ${sectionName} up`}>
                        <Icon name="chevron-down" size={16} className={styles.up} />
                        <span aria-hidden="true">Up</span>
                      </button>
                      <button type="button" className={styles.control} data-act="down" disabled={index === blocks.length - 1} onClick={() => move(index, index + 1, 'down')} aria-label={`Move ${sectionName} down`}>
                        <Icon name="chevron-down" size={16} />
                        <span aria-hidden="true">Down</span>
                      </button>
                      <button type="button" className={styles.control} data-act="remove" onClick={() => remove(index)} aria-label={`Remove ${sectionName}`}>
                        <Icon name="close" size={16} />
                        <span aria-hidden="true">Remove</span>
                      </button>
                    </span>
                  )}
                </div>
                {open ? (
                  <div id={bodyId} data-body className={styles.body}>
                    {own[''] ? (
                      <p className={styles.error} role="alert">
                        <Icon name="alert" size={16} />
                        <span>{own['']}</span>
                      </p>
                    ) : null}
                    <fieldset disabled={readOnly} className={styles.bodyFields}>
                      <legend className="visually-hidden">{sectionName}</legend>
                      <SectionForm
                        block={block}
                        index={index}
                        blocks={blocks}
                        id={`${idBase}-s${key}`}
                        errors={own}
                        anchorFollows={fresh.has(key)}
                        onAnchorTyped={() =>
                          setFresh((s) => {
                            const next = new Set(s)
                            next.delete(key)
                            return next
                          })
                        }
                        update={(next) =>
                          onChange(
                            blocks.map((b, i) => (i === index ? next : b)),
                            blocks.map((_, i) => i),
                          )
                        }
                      />
                    </fieldset>
                    {live.length ? (
                      <div className={styles.live}>
                        <p className={styles.liveTitle}>Correct before publishing:</p>
                        <ul className={styles.liveList}>
                          {live.map((problem, i) => (
                            <li key={`${problem.path}-${i}`}>
                              <span className={styles.where}>{partLabel(problem.path)}:</span> {problem.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <CopyNotes notes={notes} labelFor={partLabel} />
                    {readOnly ? null : (
                      <>
                        {blocks.length > 1 ? <MoveTo index={index} count={blocks.length} name={sectionName} onMove={(to) => move(index, to, 'move')} /> : null}
                        <div className={styles.bodyActions}>
                          <AddMenu label="Add section below" kinds={kinds} onAdd={(type) => add(type, index + 1)} />
                          {blocks.length < 120 ? (
                            <Button type="button" variant="secondary" onClick={() => duplicate(index)}>
                              Duplicate section<span className="visually-hidden">: {sectionName}</span>
                            </Button>
                          ) : null}
                        </div>
                      </>
                    )}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ol>
        {readOnly ? null : <AddMenu label="Add section" kinds={kinds} onAdd={(type) => add(type, blocks.length)} end full={blocks.length >= 120 ? 'A page can have up to 120 sections.' : undefined} />}
        <p className="visually-hidden" aria-live="polite">
          {said}
        </p>
      </section>
    </ToolsContext.Provider>
  )
}

/** Moves the open section straight to a place in the page, for a page too long to step through. */
function MoveTo({ index, count, name, onMove }: { index: number; count: number; name: string; onMove: (to: number) => void }) {
  const id = useId()
  const [to, setTo] = useState(index)
  const [from, setFrom] = useState(index)
  if (from !== index) {
    // Moved, or others moved around it: the choice starts from where it is now.
    setFrom(index)
    setTo(index)
  }
  return (
    <div className={styles.moveTo}>
      <Field id={id} label="Move to position">
        {(p) => (
          <Select {...p} data-act="move" value={String(to)} onChange={(e) => setTo(Number(e.target.value))}>
            {Array.from({ length: count }, (_, i) => (
              <option key={i} value={i}>
                {i === index ? `${i + 1} (now)` : i === 0 ? '1 (first)' : i === count - 1 ? `${i + 1} (last)` : i + 1}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Button type="button" variant="secondary" disabled={to === index} onClick={() => onMove(to)}>
        Move<span className="visually-hidden"> {name}</span>
      </Button>
    </div>
  )
}
