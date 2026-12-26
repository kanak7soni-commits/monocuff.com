'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardPageDraftAction, duplicatePageAction, removePageAction, restorePageAction, savePageAction, unpublishPageAction, unschedulePageAction, type PageActionResult } from '@/app/actions/admin/site/pages'
import type { Block, ContentSection } from '@/content/types'
import { istDay } from '@/lib/dates'
import { anchorFor } from '@/lib/site/block-editing'
import { CONTENT_SECTIONS, CREDITS_PAGE, mayUnpublish, pageDocumentSchema, SECTION_PATHS, type PageDocument } from '@/lib/site/content'
import { checkCopy, META_MAX } from '@/lib/site/copy-checks'
import { pageFields } from '@/lib/site/copy-fields'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import { wordingNotes } from '@/lib/site/side-checks'
import type { HistoryRow } from '@/lib/site/versions'
import { siteIndexOf, type LinkChoice } from '@/lib/site/links'
import type { PickedProduct } from '@/server/admin/site/products'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { BlockEditor, sectionFieldLabel, SideOptions, ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { CropPicker } from '@/ui/admin/CropPicker'
import { ConflictNotice, DraftBar, intentOf, KeptWords, showInPreviewTab, useDocumentState, useOpenAdded, type DraftIntent } from '@/ui/admin/DraftBar'
import { LinkField } from '@/ui/admin/LinkField'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { RepeatList } from '@/ui/admin/RepeatList'
import { ToFinish, useToFinish } from '@/ui/admin/ToFinish'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Button } from '@/ui/Button'
import { WholeCount } from '@/ui/CharacterCount'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { ChangeAddress } from '../../_shell/ChangeAddress'
import { AddressLine, CreditsWarning, Duplicate, PageLinks, TakeOff, Unpublish, useShiftingErrors } from './editor-parts'
import styles from './pages.module.css'

const SECTIONS_HINT = 'Text, photographs, products, questions and more, in order. Open a section to edit it.'
/** The scheduled job deletes by src/lib/retention.ts, and does not read the page. */
const PERIODS_HINT = 'Personal data is deleted after the periods in this policy. If you change a period here, please ask a developer to change it in the shop as well.'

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
  slug: 'Web address',
  section: 'Page type',
  'hero.src': 'Photograph',
  'hero.alt': 'Description of the photograph',
}

/** The frames a campaign's photograph fills (src/ui/ContentPage/CampaignPage.module.css). */
const CAMPAIGN_FRAMES = [
  { label: 'Computers', aspect: 21 / 9 },
  { label: 'Phones', aspect: 4 / 5 },
]

const labelFor = (path: string) => {
  if (LABELS[path]) return LABELS[path]
  const action = /^actions\.(\d+)\.(label|href)$/.exec(path)
  if (action) return `Button ${Number(action[1]) + 1}, ${action[2] === 'label' ? 'text' : 'address'}`
  return path
}

/** The page as sent: empty optional parts left out, so the shop shows nothing for them. */
function cleaned(value: PageDocument, section: ContentSection): PageDocument {
  // A campaign page has one button, which may be left out.
  const actions = section === 'offers' ? value.actions?.slice(0, 1).filter((action) => action.label.trim() || action.href.trim()) : value.actions
  return {
    ...value,
    // Only a campaign page has a photograph above its title.
    hero: section === 'offers' && value.hero?.src ? value.hero : undefined,
    intro: value.intro?.trim() ? value.intro : undefined,
    updated: value.updated || undefined,
    actions: actions?.length ? actions : undefined,
  } as PageDocument
}

export interface PageEditorProps {
  /** Null while adding a page: the first save adds it. */
  id: number | null
  /** The page's address; null while adding. */
  href: string | null
  section: ContentSection
  /** One of the fixed pages (FIXED_PAGES): edited, never removed or moved. */
  fixed: boolean
  /** Today, Indian time ("2026-10-29"): a page being published with an older Last updated is offered this one. */
  today: string
  /** Photographs in use that Credits names, for the warning before it is unpublished. */
  credited?: readonly string[]
  value: PageDocument
  version: number
  /** The state line for the DraftBar ("Draft saved at 3:40 pm by Arjun Shah, not yet published."). */
  state: string
  hasDraft: boolean
  /** When the draft goes on the shop by itself (ISO), or null. */
  scheduledAt: string | null
  isPublished: boolean
  facts: readonly FactOption[]
  linkChoices: readonly LinkChoice[]
  products: Record<string, PickedProduct>
  history: readonly HistoryRow[]
  /** What links to the page (it cannot be taken off the shop or removed until they change). */
  linkedFrom: readonly { label: string; officeHref: string }[]
  /** The menus it can be added to with one press. */
  addTo: readonly ('menu' | 'footer')[]
  /** Why this person cannot change it (assistants), or null. */
  readOnly: string | null
  /** Whose unsaved words are kept (KeptWords): the staff member the page was drawn for. */
  staffId: string
  canUpload: boolean
}

/**
 * A written page's editor (Site, Pages): its address (with Change address), title, description for search engines (with
 * its count against 160 characters, facts filled in), introduction, "Last updated", the buttons
 * after the introduction (the first filled, the second outlined) and the sections (BlockEditor),
 * each with "Replacement text" where SIDES.md gives it. Save draft, Preview, Publish and
 * Discard draft in the DraftBar; versions with Restore; taking the page off the shop or removing it
 * last, refused (and said so before anyone tries) while anything links to it.
 */
export function PageEditor(props: PageEditorProps) {
  const { id, href, fixed, facts, linkChoices, history, linkedFrom, addTo, readOnly, canUpload } = props
  // Ids made for this editor: the office keeps a page it left mounted but hidden (Cache Components), so a fixed id would be on the page twice and the bar's buttons could send the hidden form.
  const uid = useId()
  const FORM = `${uid}form`
  const doc = useDocumentState(props.value, props.version)
  const { value, setValue } = doc
  const [section, setSection] = useState<ContentSection>(props.section)
  const [slug, setSlug] = useState('')
  const [slugTyped, setSlugTyped] = useState(false)
  const [intent, setIntent] = useState<DraftIntent | null>(null)
  const adding = id === null
  const { opening, open } = useOpenAdded()
  // About and Credits, of the fixed pages, can be unpublished.
  const closable = Boolean(href && mayUnpublish(href))

  const form = useAdminForm<PageActionResult>(savePageAction, {
    onSuccess: (result) => {
      // Saved with "Set Last updated to today", or published on another day than planned: the date it was given.
      const dated = result.value as PageDocument | undefined
      doc.saved(result, dated && ((current) => ({ ...current, updated: dated.updated })))
      if (result.message) toast({ message: result.message })
      if (adding && result.id) {
        showInPreviewTab(`/admin/preview/pages/${result.id}`)
        open(`/admin/site/pages/${result.id}`)
      }
    },
  })
  const working = form.pending || opening
  const { errors, reorder } = useShiftingErrors(form.errors, form.result)
  const failed = form.result && !form.result.ok ? form.result : null

  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const sent = useMemo(() => cleaned(value, section), [value, section])
  const notes = useMemo(() => {
    const report = checkCopy(pageFields(sent), { facts: values, sitePaths: siteIndexOf(linkChoices) }).notes.filter((n) => !n.path.startsWith('blocks.'))
    return [...report, ...wordingNotes([{ path: 'description', text: sent.description, oneSide: sent.descriptionOneSide }, { path: 'intro', text: sent.intro, oneSide: sent.introOneSide }])]
  }, [sent, values, linkChoices])
  const toFinish = useToFinish(pageDocumentSchema, sent, { copy: pageFields, values, linkChoices })
  const set = (next: Partial<PageDocument>) => setValue((current) => ({ ...current, ...next }))
  const descriptionLength = withFacts(value.description, values).length
  const prefix = SECTION_PATHS[section].prefix
  const campaign = section === 'offers'
  const shownSlug = slugTyped ? slug : anchorFor(value.title || '') === 'section' ? '' : anchorFor(value.title || '')

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    setIntent(intentOf(event))
    form.onSubmit(event)
  }

  const tools = {
    idBase: uid,
    name: '',
    facts,
    values,
    linkChoices,
    canUpload,
    readOnly: Boolean(readOnly),
    variant: 'page' as const,
    products: props.products,
    rememberProduct: () => {},
  }

  return (
    <>
      {id && href ? (
        <AddressLine href={href} note={fixed ? (closable ? 'This is a fixed page. It can be edited, but its web address cannot be changed.' : 'This is a fixed page. It can be edited, but not unpublished, removed or moved.') : null}>
          {readOnly || fixed ? null : <ChangeAddress kind="page" id={id} version={doc.version} prefix={prefix} slug={href.slice(prefix.length)} section={props.section} wasPublished={props.isPublished} />}
        </AddressLine>
      ) : null}
      {readOnly ? null : <KeptWords id={`page-${id ?? 'new'}`} staffId={props.staffId} doc={doc} />}
      <OfficeForm id={FORM} onSubmit={onSubmit} noValidate inert={adding && working} className={styles.form}>
        <input type="hidden" name="version" value={doc.version} />
        {id ? <input type="hidden" name="id" value={id} /> : null}
        {adding ? <input type="hidden" name="slug" value={shownSlug} /> : null}
        <input type="hidden" name="value" value={JSON.stringify(sent)} />

        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">Page</legend>

            {adding ? (
              <div className={styles.group}>
                  <Field id={`${uid}section`} label="Page type" hint={campaign ? 'For a festival, a launch or a sale: a photograph across the page, a button and rows of products.' : 'Sets the start of the page’s web address.'} error={errors.section}>
                    {(p) => (
                      <Select
                        {...p}
                        name="section"
                        value={section}
                        onChange={(e) => {
                          setSection(e.target.value as ContentSection)
                          doc.touch()
                        }}
                      >
                        {CONTENT_SECTIONS.map((s) => (
                          <option key={s} value={s}>
                            {SECTION_PATHS[s].label} ({SECTION_PATHS[s].prefix}…)
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field id={`${uid}slug`} label="Web address" hint="Created from the title. It can be changed later." error={errors.slug}>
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
                          aria-label={`Web address, after ${prefix}`}
                          onChange={(e) => {
                            setSlugTyped(true)
                            setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))
                            doc.touch()
                          }}
                        />
                      </span>
                    )}
                  </Field>
              </div>
            ) : null}

            {campaign ? (
              <div className={styles.group}>
                <p className={styles.note}>The photograph is shown across the whole page, above the title. A wide photograph works best.</p>
                <PhotoPicker
                  legend="Photograph"
                  value={value.hero ?? null}
                  onChange={(photo) => set({ hero: photo ? { ...photo, position: photo.src === value.hero?.src ? value.hero.position : undefined } : undefined })}
                  errors={{ src: errors['hero.src'], alt: errors['hero.alt'] }}
                  canUpload={canUpload && !readOnly}
                  name="hero"
                />
                {value.hero ? <CropPicker legend="Crop position" photo={value.hero} value={value.hero.position} onChange={(position) => set({ hero: { ...value.hero!, position } })} frames={CAMPAIGN_FRAMES} error={errors['hero.position']} /> : null}
              </div>
            ) : null}

            <div className={styles.group}>
              <WordsField id={`${uid}title`} name="title" label="Title" hint="Shown as the page heading and in the browser tab." value={value.title} onChange={(title) => set({ title })} error={errors.title} max={80} />
            </div>

            <div className={styles.group}>
              <WordsField
                id={`${uid}description`}
                name="description"
                label="Description for search engines"
                hint="One or two sentences, shown in search results and shared links."
                value={value.description}
                onChange={(description) => set({ description })}
                error={errors.description}
                multiline
                rows={3}
              />
              <WholeCount length={descriptionLength} max={META_MAX} including="including details inserted from Settings" />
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
                hint="Shown in larger text under the title."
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

            {campaign ? null : (
              <div className={styles.group}>
                <div className={styles.dateRow}>
                  <Field
                    id={`${uid}updated`}
                    label="Last updated"
                    optional
                    hint="Shown under the introduction, for example Last updated 26 October 2026. If a change in Settings alters the page after this date, the date of that change is shown. Leave blank to hide it."
                    error={errors.updated}
                  >
                    {(p) => <TextInput {...p} name="updated" type="date" value={value.updated ?? ''} onChange={(e) => set({ updated: (e.target.value || undefined) as PageDocument['updated'] })} />}
                  </Field>
                  {readOnly ? null : (
                    <Button type="button" variant="secondary" onClick={() => set({ updated: istDay() as PageDocument['updated'] })}>
                      Today
                    </Button>
            )}
              </div>
            </div>
            )}

            <div className={styles.group}>
              {campaign ? (
                <LinkField
                  legend="Button after the introduction"
                  optional
                  name="actions.0"
                  value={value.actions?.[0] ?? { label: '', href: '' }}
                  onChange={(action) => set({ actions: [action] })}
                  linkChoices={linkChoices}
                  facts={facts}
                  labelHint="For example Shop the edit."
                  errors={{ label: errors['actions.0.label'], href: errors['actions.0.href'] }}
                />
              ) : (
                <RepeatList<{ label: string; href: string }>
                  legend="Buttons after the introduction"
                  hint="Up to two. The first is filled and the second is outlined."
                  items={value.actions ?? []}
                  onChange={(actions, order) => {
                    reorder('actions', order)
                    set({ actions })
                  }}
                  itemLabel={(action, i) => action.label || `Button ${i + 1}`}
                  newItem={readOnly ? undefined : () => ({ label: '', href: '' })}
                  addLabel="Add button"
                  max={2}
                  movable={!readOnly}
                  empty="No buttons added."
                  error={errors.actions}
                  render={(action, i, update) => (
                    <LinkField
                      legend={i === 0 ? 'Filled button' : 'Outlined button'}
                      name={`actions.${i}`}
                      value={action}
                      onChange={(next) => update(next)}
                      linkChoices={linkChoices}
                      facts={facts}
                      labelMax={60}
                      labelHint="For example Read our returns policy."
                      errors={{ label: errors[`actions.${i}.label`], href: errors[`actions.${i}.href`] }}
                    />
                  )}
                />
              )}
            </div>
          </fieldset>
        </ToolsContext.Provider>

        <BlockEditor
          legend="Sections"
          hint={href === '/legal/privacy' ? `${SECTIONS_HINT} ${PERIODS_HINT}` : SECTIONS_HINT}
          blocks={value.blocks as Block[]}
          onChange={(blocks, order) => {
            reorder('blocks', order)
            set({ blocks: blocks as PageDocument['blocks'] })
          }}
          errors={errors}
          answer={form.result}
          name="blocks"
          variant="page"
          facts={facts}
          linkChoices={linkChoices}
          products={props.products}
          canUpload={canUpload}
          readOnly={Boolean(readOnly)}
        />

        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={labelFor} />
        {readOnly ? null : <ToFinish id={`${uid}finish`} problems={toFinish} labelFor={(path) => sectionFieldLabel(sent.blocks as Block[], path) ?? labelFor(path)} />}
      </OfficeForm>

      <DraftBar
        form={FORM}
        kept
        version={doc.version}
        edited={doc.edited}
        state={adding ? 'New page. Not visible to customers until it is published.' : props.state}
        drafts
        hasDraft={props.hasDraft}
        previewHref={id ? `/admin/preview/pages/${id}` : null}
        toFinish={{ id: `${uid}finish`, count: Object.keys(toFinish).length }}
        pending={working}
        intent={intent}
        discard={id && props.isPublished ? { action: discardPageDraftAction, hidden: { id: String(id), version: String(doc.version) } } : undefined}
        schedule={{ at: props.scheduledAt, error: errors.publishAt, cancel: id ? { action: unschedulePageAction, hidden: { id: String(id), version: String(doc.version) } } : undefined }}
        option={
          value.updated && value.updated < props.today && (doc.edited || props.hasDraft) ? (
            <Checkbox form={FORM} name="dateToday" defaultChecked label="Set Last updated to today" />
          ) : null
        }
        readOnly={readOnly}
      />

      {id ? <PageLinks id={id} isPublished={props.isPublished} fixed={fixed && !closable} linkedFrom={linkedFrom} addTo={readOnly ? [] : addTo} /> : null}

      {id && !readOnly ? <Duplicate what="page" id={id} action={duplicatePageAction} /> : null}

      {id && href && !readOnly && !fixed ? (
        <TakeOff
          what="page"
          href={href}
          where="the shop"
          isPublished={props.isPublished}
          linkedFrom={linkedFrom}
          hidden={{ id: String(id), version: String(doc.version) }}
          unpublish={unpublishPageAction}
          onUnpublished={doc.moved}
          remove={removePageAction}
          listHref="/admin/site/pages"
        />
      ) : null}

      {id && href && !readOnly && fixed && closable && props.isPublished ? (
        <Unpublish href={href} linkedFrom={linkedFrom} hidden={{ id: String(id), version: String(doc.version) }} unpublish={unpublishPageAction} onUnpublished={doc.moved}>
          {href === CREDITS_PAGE ? <CreditsWarning photographs={props.credited ?? []} /> : null}
        </Unpublish>
      ) : null}

      {id ? (
        <div className={styles.history}>
          <VersionHistory
            versions={history}
            of={{ kind: 'page', ref: String(id) }}
            viewHref={`/admin/preview/pages/${id}`}
            outcome="The restored version is saved as a draft."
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
