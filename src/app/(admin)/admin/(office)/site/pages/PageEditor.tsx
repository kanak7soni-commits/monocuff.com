'use client'

import { useRouter } from 'next/navigation'
import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardPageDraftAction, removePageAction, restorePageAction, savePageAction, unpublishPageAction, type PageActionResult } from '@/app/actions/admin/site/pages'
import type { Block, ContentSection } from '@/content/types'
import { anchorFor } from '@/lib/site/block-editing'
import { CONTENT_SECTIONS, SECTION_PATHS, type PageDocument } from '@/lib/site/content'
import { checkCopy, META_MAX } from '@/lib/site/copy-checks'
import { pageFields } from '@/lib/site/copy-fields'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import { wordingNotes } from '@/lib/site/side-checks'
import type { HistoryRow } from '@/lib/site/versions'
import type { PickedProduct } from '@/server/admin/site/products'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { BlockEditor, SideOptions, ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { LinkField } from '@/ui/admin/LinkField'
import { RepeatList } from '@/ui/admin/RepeatList'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { TakeOff, todayInIndia, useShiftingErrors } from './editor-parts'
import styles from './pages.module.css'

/** What each part of the page is called in notes and problems. */
const LABELS: Record<string, string> = {
  title: 'Title',
  description: 'Description for search engines',
  'descriptionOneSide.women': 'Description, women only',
  'descriptionOneSide.men': 'Description, men only',
  intro: 'Introduction',
  'introOneSide.women': 'Introduction, women only',
  'introOneSide.men': 'Introduction, men only',
  updated: 'Last updated',
  slug: 'Address',
  section: 'Part of the site',
}

const labelFor = (path: string) => {
  if (LABELS[path]) return LABELS[path]
  const action = /^actions\.(\d+)\.(label|href)$/.exec(path)
  if (action) return `Button ${Number(action[1]) + 1}, ${action[2] === 'label' ? 'its words' : 'its address'}`
  return path
}

/** The page as sent: empty optional parts left out, so the shop shows nothing for them. */
function cleaned(value: PageDocument): PageDocument {
  return {
    ...value,
    intro: value.intro?.trim() ? value.intro : undefined,
    updated: value.updated || undefined,
    actions: value.actions?.length ? value.actions : undefined,
  } as PageDocument
}

export interface PageEditorProps {
  /** Null while adding a page: the first save adds it. */
  id: number | null
  /** The page's address (fixed once added); null while adding. */
  href: string | null
  section: ContentSection
  /** One of the four fixed pages: edited, never taken off the shop, removed or moved. */
  fixed: boolean
  value: PageDocument
  version: number
  /** The state line for the DraftBar ("Draft saved at 3:40 pm by Arjun Shah, not yet on the shop."). */
  state: string
  hasDraft: boolean
  isPublished: boolean
  facts: readonly FactOption[]
  paths: readonly string[]
  products: Record<string, PickedProduct>
  history: readonly HistoryRow[]
  /** What links to the page (it cannot be taken off the shop or removed until they change). */
  linkedFrom: readonly { label: string; officeHref: string }[]
  /** Why this person cannot change it (assistants), or null. */
  readOnly: string | null
  canUpload: boolean
}

/**
 * A written page's editor (Site, Pages): its address, title, description for search engines (with
 * its count against 160 characters, facts filled in), introduction, "Last updated", the buttons
 * after the introduction (the first filled, the second outlined) and the sections (BlockEditor),
 * each with "Wording for one side" where SIDES.md gives it. Save draft, Preview, Publish and
 * Discard draft in the DraftBar; versions with Restore; taking the page off the shop or removing it
 * last, refused (and said so before anyone tries) while anything links to it.
 */
export function PageEditor(props: PageEditorProps) {
  const { id, href, fixed, facts, paths, history, linkedFrom, readOnly, canUpload } = props
  // Ids made for this editor: the office keeps a page it left mounted but hidden (Cache Components), so a fixed id would be on the page twice and the bar's buttons could send the hidden form.
  const uid = useId()
  const FORM = `${uid}form`
  const router = useRouter()
  const doc = useDocumentState(props.value, props.version)
  const { value, setValue } = doc
  const [section, setSection] = useState<ContentSection>(props.section)
  const [slug, setSlug] = useState('')
  const [slugTyped, setSlugTyped] = useState(false)
  const [intent, setIntent] = useState<DraftIntent | null>(null)
  const adding = id === null

  const form = useAdminForm<PageActionResult>(savePageAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
      if (adding && result.id) router.replace(`/admin/site/pages/${result.id}`)
    },
  })
  const { errors, reorder } = useShiftingErrors(form.errors, form.result)
  const failed = form.result && !form.result.ok ? form.result : null

  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const sent = cleaned(value)
  const notes = useMemo(() => {
    const report = checkCopy(pageFields(sent), { facts: values, sitePaths: { paths } }).notes.filter((n) => !n.path.startsWith('blocks.'))
    return [...report, ...wordingNotes([{ path: 'description', text: sent.description, oneSide: sent.descriptionOneSide }, { path: 'intro', text: sent.intro, oneSide: sent.introOneSide }])]
  }, [sent, values, paths])
  const set = (next: Partial<PageDocument>) => setValue((current) => ({ ...current, ...next }))
  const descriptionLength = withFacts(value.description, values).length
  const prefix = SECTION_PATHS[section].prefix
  const shownSlug = slugTyped ? slug : anchorFor(value.title || '') === 'section' ? '' : anchorFor(value.title || '')

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    setIntent(submitter?.value === 'publish' ? 'publish' : 'draft')
    form.onSubmit(event)
  }

  const tools = {
    idBase: uid,
    name: '',
    facts,
    values,
    paths,
    canUpload,
    readOnly: Boolean(readOnly),
    variant: 'page' as const,
    products: props.products,
    rememberProduct: () => {},
  }

  return (
    <>
      <form id={FORM} onSubmit={onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="version" value={doc.version} />
        {id ? <input type="hidden" name="id" value={id} /> : null}
        {adding ? <input type="hidden" name="slug" value={shownSlug} /> : null}
        <input type="hidden" name="value" value={JSON.stringify(sent)} />

        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">The page</legend>

            <div className={styles.group}>
              {adding ? (
                <>
                  <Field id={`${uid}section`} label="Part of the site" hint="Where the page belongs: its address starts with the part’s." error={errors.section}>
                    {(p) => (
                      <Select {...p} name="section" value={section} onChange={(e) => setSection(e.target.value as ContentSection)}>
                        {CONTENT_SECTIONS.map((s) => (
                          <option key={s} value={s}>
                            {SECTION_PATHS[s].label} ({SECTION_PATHS[s].prefix}…)
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field id={`${uid}slug`} label="Address" hint="Worked out from the title. It cannot change once the page is added, so links to it keep working." error={errors.slug}>
                    {(p) => (
                      <span className={styles.slugRow}>
                        <span className={styles.prefix} aria-hidden="true">
                          {prefix}
                        </span>
                        <TextInput
                          {...p}
                          value={shownSlug}
                          maxLength={60}
                          autoCapitalize="none"
                          spellCheck={false}
                          aria-label={`Address, after ${prefix}`}
                          onChange={(e) => {
                            setSlugTyped(true)
                            setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))
                          }}
                        />
                      </span>
                    )}
                  </Field>
                </>
              ) : (
                <p className={styles.addressLine}>
                  <span>Address</span>
                  <span className={styles.addressValue}>{href}</span>
                  <span className={styles.note}>{fixed ? 'One of the shop’s fixed pages: it can be edited, but not taken off the shop, removed or moved.' : 'Fixed once the page was added, so links to it keep working.'}</span>
                </p>
              )}
            </div>

            <div className={styles.group}>
              <WordsField id={`${uid}title`} name="title" label="Title" hint="The heading at the top of the page and the browser tab’s title." value={value.title} onChange={(title) => set({ title })} error={errors.title} max={80} serif />
            </div>

            <div className={styles.group}>
              <WordsField
                id={`${uid}description`}
                name="description"
                label="Description for search engines"
                hint="One or two plain sentences that search engines and link previews show under the title."
                value={value.description}
                onChange={(description) => set({ description })}
                error={errors.description}
                multiline
                rows={3}
              />
              <p className={descriptionLength > META_MAX ? styles.countOver : styles.count} aria-live="polite">
                <span className="num">{descriptionLength}</span> of <span className="num">{META_MAX}</span> characters with the facts filled in
                {descriptionLength > META_MAX ? `: ${descriptionLength - META_MAX} too many.` : '.'}
              </p>
              <SideOptions
                id={`${uid}description-side`}
                what="the description"
                wordings={[
                  {
                    label: 'the description',
                    value: value.descriptionOneSide,
                    onChange: (descriptionOneSide) => set({ descriptionOneSide }),
                    path: 'descriptionOneSide',
                    errors: { women: errors['descriptionOneSide.women'], men: errors['descriptionOneSide.men'] },
                    multiline: true,
                    max: 300,
                  },
                ]}
              />
            </div>

            <div className={styles.group}>
              <WordsField
                id={`${uid}intro`}
                name="intro"
                label="Introduction"
                hint="The larger words under the title."
                value={value.intro ?? ''}
                onChange={(intro) => set({ intro })}
                error={errors.intro}
                multiline
                rows={3}
                max={400}
                links
                optional
              />
              <SideOptions
                id={`${uid}intro-side`}
                what="the introduction"
                wordings={[
                  {
                    label: 'the introduction',
                    value: value.introOneSide,
                    onChange: (introOneSide) => set({ introOneSide }),
                    path: 'introOneSide',
                    errors: { women: errors['introOneSide.women'], men: errors['introOneSide.men'] },
                    multiline: true,
                    max: 400,
                    links: true,
                  },
                ]}
              />
            </div>

            <div className={styles.group}>
              <div className={styles.dateRow}>
                <Field
                  id={`${uid}updated`}
                  label="Last updated"
                  optional
                  hint="Shown under the introduction, as on the legal pages: Last updated 26 October 2026. Leave empty to leave it out."
                  error={errors.updated}
                >
                  {(p) => <TextInput {...p} name="updated" type="date" value={value.updated ?? ''} onChange={(e) => set({ updated: (e.target.value || undefined) as PageDocument['updated'] })} />}
                </Field>
                {readOnly ? null : (
                  <Button type="button" variant="secondary" onClick={() => set({ updated: todayInIndia() as PageDocument['updated'] })}>
                    Today
                  </Button>
                )}
              </div>
            </div>

            <div className={styles.group}>
              <RepeatList<{ label: string; href: string }>
                legend="Buttons after the introduction"
                hint="Two at most. The first is the page’s one filled button; the second is outlined."
                items={value.actions ?? []}
                onChange={(actions, order) => {
                  reorder('actions', order)
                  set({ actions })
                }}
                itemLabel={(action, i) => action.label || `Button ${i + 1}`}
                newItem={readOnly ? undefined : () => ({ label: '', href: '' })}
                addLabel="Add a button"
                max={2}
                movable={!readOnly}
                empty="No buttons: the words follow the introduction."
                error={errors.actions}
                render={(action, i, update) => (
                  <LinkField
                    legend={i === 0 ? 'Filled button' : 'Outlined button'}
                    name={`actions.${i}`}
                    value={action}
                    onChange={(next) => update(next)}
                    paths={paths}
                    facts={facts}
                    labelMax={60}
                    labelHint="Say where it goes, for example Read our returns policy."
                    errors={{ label: errors[`actions.${i}.label`], href: errors[`actions.${i}.href`] }}
                  />
                )}
              />
            </div>
          </fieldset>
        </ToolsContext.Provider>

        <BlockEditor
          legend="Sections"
          hint="The page’s words, headings, tables, questions and photographs, in order. Open a section to change it."
          blocks={value.blocks as Block[]}
          onChange={(blocks, order) => {
            reorder('blocks', order)
            set({ blocks: blocks as PageDocument['blocks'] })
          }}
          errors={errors}
          name="blocks"
          variant="page"
          facts={facts}
          paths={paths}
          products={props.products}
          canUpload={canUpload}
          readOnly={Boolean(readOnly)}
        />

        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={labelFor} />
      </form>

      <DraftBar
        form={FORM}
        version={doc.version}
        state={adding ? 'A new page: not on the shop until you publish it.' : props.state}
        drafts
        hasDraft={props.hasDraft}
        previewHref={id ? `/admin/preview/pages/${id}` : undefined}
        pending={form.pending}
        intent={intent}
        discard={id ? { action: discardPageDraftAction, hidden: { id: String(id), version: String(doc.version) } } : undefined}
        readOnly={readOnly}
      />

      {id && href && !readOnly && !fixed ? (
        <TakeOff
          what="page"
          href={href}
          where="the shop"
          isPublished={props.isPublished}
          linkedFrom={linkedFrom}
          hidden={{ id: String(id), version: String(doc.version) }}
          unpublish={unpublishPageAction}
          remove={removePageAction}
          listHref="/admin/site/pages"
        />
      ) : null}

      {id ? (
        <div className={styles.history}>
          <VersionHistory
            versions={history}
            outcome="It becomes the draft, to check and publish."
            restore={
              readOnly
                ? undefined
                : {
                    action: restorePageAction,
                    hidden: { id: String(id), version: String(doc.version) },
                    onRestored: (result) => {
                      if (result.value && result.version) doc.replace(result.value as PageDocument, result.version)
                    },
                  }
            }
          />
        </div>
      ) : null}
    </>
  )
}
