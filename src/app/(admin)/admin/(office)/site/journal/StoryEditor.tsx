'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardStoryDraftAction, duplicateStoryAction, removeStoryAction, restoreStoryAction, saveStoryAction, unpublishStoryAction, unscheduleStoryAction, type StoryActionResult } from '@/app/actions/admin/site/stories'
import { blocksFor, readingMinutes, readTimeLabel } from '@/content/text'
import type { Block, Figure } from '@/content/types'
import { istDay } from '@/lib/dates'
import { anchorFor } from '@/lib/site/block-editing'
import { JOURNAL_THEMES, storyDocumentSchema, type StoryDocument } from '@/lib/site/content'
import { checkCopy, META_MAX } from '@/lib/site/copy-checks'
import { storyFields } from '@/lib/site/copy-fields'
import { resolveFacts, withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import type { ShopState } from '@/lib/sides'
import type { StoryGround } from '@/lib/site/appearance'
import type { HistoryRow } from '@/lib/site/versions'
import { siteIndexOf, type LinkChoice } from '@/lib/site/links'
import type { PickedProduct } from '@/server/admin/site/products'
import type { StoryOption } from '@/server/admin/site/written'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { BlockEditor, figureFrom, sectionFieldLabel, SideOptions, ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, intentOf, KeptWords, showInPreviewTab, useDocumentState, useOpenAdded, type DraftIntent } from '@/ui/admin/DraftBar'
import { CropPicker, type CropFrame } from '@/ui/admin/CropPicker'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { ProductPicker } from '@/ui/admin/ProductPicker'
import { productNamed } from '@/ui/admin/ProductPicker/named'
import { ToFinish, useToFinish } from '@/ui/admin/ToFinish'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { WholeCount } from '@/ui/CharacterCount'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { ChangeAddress } from '../../_shell/ChangeAddress'
import { AddressLine, Duplicate, TakeOff, useShiftingErrors } from '../pages/editor-parts'
import styles from '../pages/pages.module.css'

const LABELS: Record<string, string> = {
  title: 'Title',
  description: 'Description for search engines',
  standfirst: 'Summary',
  category: 'Category',
  author: 'Written by',
  photographer: 'Photographs by',
  date: 'Date',
  'hero.src': 'Main photograph',
  'hero.alt': 'Main photograph description',
  'hero.title': 'Main photograph title',
  'hero.caption': 'Main photograph caption',
  'hero.titleOneSide.men': 'Main photograph replacement title',
  'hero.captionOneSide.men': 'Main photograph replacement caption',
  'teaser.src': 'Card photograph',
  'teaser.alt': 'Card photograph description',
  readNext: 'Read next',
  slug: 'Web address',
}

const labelFor = (path: string) => LABELS[path] ?? (path.startsWith('productSlugs') ? 'Shop the story' : path)

const THEME_LABELS: Record<(typeof JOURNAL_THEMES)[number], string> = {
  slate: 'Slate (cool grey)',
  sage: 'Sage (soft green)',
  rust: 'Rust (warm brown)',
}

/** The story as sent: the card's photograph left out when none is chosen. */
function cleaned(value: StoryDocument): StoryDocument {
  return {
    ...value,
    photographer: value.photographer?.trim() ? value.photographer : undefined,
    teaser: value.teaser?.src ? value.teaser : undefined,
    theme: value.theme || undefined,
  } as StoryDocument
}

/** The shapes a story's photographs are cropped to: the main one at the top of the story on phones, and on its card. */
const CARD_FRAMES: readonly CropFrame[] = [{ label: 'On journal cards', aspect: 4 / 5 }]
const HERO_FRAMES: readonly CropFrame[] = [{ label: 'On phones', aspect: 4 / 3 }, ...CARD_FRAMES]

export interface StoryEditorProps {
  /** Null while adding a story: the first save adds it. */
  id: number | null
  slug: string | null
  value: StoryDocument
  version: number
  state: string
  hasDraft: boolean
  /** When the draft goes on the shop by itself (ISO), or null. */
  scheduledAt: string | null
  isPublished: boolean
  facts: readonly FactOption[]
  linkChoices: readonly LinkChoice[]
  products: Record<string, PickedProduct>
  /** The stories on the journal it can offer as Read next. */
  stories: readonly StoryOption[]
  /** The kinds of story to choose from (Journal page). */
  kinds: readonly string[]
  history: readonly HistoryRow[]
  linkedFrom: readonly { label: string; officeHref: string }[]
  /** What the shop sells now: the reading time is worked out from what shows. */
  shopState: ShopState
  /** The background colours the shop leaves out, because its words could not be read on them in the colours of Settings, Appearance. */
  groundsLeftOut: readonly StoryGround[]
  readOnly: string | null
  /** Whose unsaved words are kept (KeptWords): the staff member the page was drawn for. */
  staffId: string
  canUpload: boolean
}

/**
 * A journal story's editor (Site, Journal): its address, title, description for search engines,
 * standfirst, kind, journal, byline, date, the photograph at the top (and the cards' own, if
 * different), the seasonal ground, the sections (BlockEditor, everything in the house face),
 * Shop the story and Read next, with the reading time worked out as the shop does. Drafts, Preview,
 * Publish, versions, and taking it off the journal, as for pages.
 */
export function StoryEditor(props: StoryEditorProps) {
  const { id, slug: storedSlug, facts, linkChoices, stories, kinds, history, linkedFrom, readOnly, canUpload } = props
  // Ids made for this editor: the office keeps a page it left mounted but hidden (Cache Components), so a fixed id would be on the page twice and the bar's buttons could send the hidden form.
  const uid = useId()
  const FORM = `${uid}form`
  const doc = useDocumentState(props.value, props.version)
  const { value, setValue } = doc
  const [slug, setSlug] = useState('')
  const [slugTyped, setSlugTyped] = useState(false)
  const [intent, setIntent] = useState<DraftIntent | null>(null)
  // The products known by address (their cards): those chosen on this visit and those that come with the page, again after a version is restored.
  const [chosen, setChosen] = useState<Record<string, PickedProduct>>({})
  const known = { ...props.products, ...chosen }
  const adding = id === null
  const { opening, open } = useOpenAdded()

  const form = useAdminForm<StoryActionResult>(saveStoryAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
      if (adding && result.id) {
        showInPreviewTab(`/admin/preview/stories/${result.id}`)
        open(`/admin/site/journal/${result.id}`)
      }
    },
  })
  const working = form.pending || opening
  const { errors, reorder } = useShiftingErrors(form.errors, form.result)
  const failed = form.result && !form.result.ok ? form.result : null

  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const sent = useMemo(() => cleaned(value), [value])
  const notes = useMemo(
    () => checkCopy(storyFields(sent), { facts: values, sitePaths: siteIndexOf(linkChoices) }).notes.filter((n) => !n.path.startsWith('blocks.')),
    [sent, values, linkChoices],
  )
  const toFinish = useToFinish(storyDocumentSchema, sent, { copy: storyFields, values, linkChoices })
  const set = (next: Partial<StoryDocument>) => setValue((current) => ({ ...current, ...next }))
  const picked: PickedProduct[] = value.productSlugs.map((slug) => productNamed(slug, known))
  const descriptionLength = withFacts(value.description, values).length
  const minutes = readingMinutes(blocksFor(resolveFacts(value.blocks as Block[], values), props.shopState))
  const shownSlug = slugTyped ? slug : anchorFor(value.title || '') === 'section' ? '' : anchorFor(value.title || '')

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    setIntent(intentOf(event))
    form.onSubmit(event)
  }

  const tools = { idBase: uid, name: '', facts, values, linkChoices, canUpload, readOnly: Boolean(readOnly), variant: 'story' as const, products: props.products, rememberProduct: () => {} }
  const figure = (part: 'hero' | 'teaser') => (value[part] as Figure | undefined) ?? { src: '', alt: '' }
  const setFigure = (part: 'hero' | 'teaser', next: Partial<Figure>) => set({ [part]: { ...figure(part), ...next } } as Partial<StoryDocument>)

  return (
    <>
      {id && storedSlug ? (
        <AddressLine href={`/journal/${storedSlug}`}>
          {readOnly ? null : <ChangeAddress kind="story" id={id} version={doc.version} prefix="/journal/" slug={storedSlug} wasPublished={props.isPublished} />}
        </AddressLine>
      ) : null}
      {readOnly ? null : <KeptWords id={`story-${id ?? 'new'}`} staffId={props.staffId} doc={doc} />}
      <OfficeForm id={FORM} onSubmit={onSubmit} noValidate inert={adding && working} className={styles.form}>
        <input type="hidden" name="version" value={doc.version} />
        {id ? <input type="hidden" name="id" value={id} /> : null}
        {adding ? <input type="hidden" name="slug" value={shownSlug} /> : null}
        <input type="hidden" name="value" value={JSON.stringify(sent)} />

        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">Story</legend>

            {adding ? (
            <div className={styles.group}>
                <Field id={`${uid}slug`} label="Web address" hint="Created from the title. It can be changed later." error={errors.slug}>
                  {(p) => (
                    <span className={styles.slugRow}>
                      <span className={styles.prefix} aria-hidden="true">
                        /journal/
                      </span>
                      <TextInput
                        {...p}
                        value={shownSlug}
                        maxLength={60}
                        autoCapitalize="none"
                        spellCheck={false}
                        aria-label="Web address, after /journal/"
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

            <div className={styles.group}>
              <WordsField id={`${uid}title`} name="title" label="Title" value={value.title} onChange={(title) => set({ title })} error={errors.title} max={100} />
              <WordsField id={`${uid}standfirst`} name="standfirst" label="Summary" hint="Shown under the title and on journal cards." value={value.standfirst} onChange={(standfirst) => set({ standfirst })} error={errors.standfirst} multiline rows={2} max={300} />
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
            </div>

            <div className={styles.group}>
              <div className={styles.pair}>
                <Field id={`${uid}category`} label="Category" hint="Shown above the title. The list is edited in Journal page." error={errors.category}>
                  {(p) => (
                    <Select {...p} name="category" value={value.category} onChange={(e) => set({ category: e.target.value })}>
                      {(kinds.includes(value.category) ? kinds : [value.category, ...kinds]).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field id={`${uid}author`} label="Written by" error={errors.author}>
                  {(p) => <TextInput {...p} name="author" value={value.author} maxLength={60} autoComplete="off" onChange={(e) => set({ author: e.target.value })} />}
                </Field>
                <Field id={`${uid}photographer`} label="Photographs by" optional error={errors.photographer}>
                  {(p) => <TextInput {...p} name="photographer" value={value.photographer ?? ''} maxLength={60} autoComplete="off" onChange={(e) => set({ photographer: e.target.value })} />}
                </Field>
                <Field id={`${uid}date`} label="Date" hint={value.date > istDay() ? 'This date is in the future. To publish the story that day, choose the time in Publish on below.' : 'Stories are listed by this date, newest first.'} error={errors.date}>
                  {(p) => <TextInput {...p} name="date" type="date" value={value.date} onChange={(e) => set({ date: e.target.value as StoryDocument['date'] })} />}
                </Field>
                <Field
                  id={`${uid}theme`}
                  label="Background colour"
                  optional
                  hint={
                    value.theme && props.groundsLeftOut.includes(value.theme)
                      ? 'With the colours chosen in Settings, Appearance, text, borders or buttons would not be clear on this background. The story is shown on the page background.'
                      : 'The background colour of the story page.'
                  }
                  error={errors.theme}
                >
                  {(p) => (
                    <Select {...p} name="theme" value={value.theme ?? ''} onChange={(e) => set({ theme: (e.target.value || undefined) as StoryDocument['theme'] })}>
                      <option value="">Default</option>
                      {JOURNAL_THEMES.map((t) => (
                        <option key={t} value={t}>
                          {THEME_LABELS[t]}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
            </div>

            <div className={styles.group}>
              <PhotoPicker
                legend="Main photograph"
                value={value.hero.src ? { src: value.hero.src, width: value.hero.width, height: value.hero.height, alt: value.hero.alt } : null}
                onChange={(photo) => setFigure('hero', figureFrom(photo, value.hero))}
                errors={{ src: errors['hero.src'] ?? errors['hero.width'], alt: errors['hero.alt'] }}
                canUpload={canUpload && !readOnly}
                name="hero"
              />
              {value.hero.src ? (
                <CropPicker legend="Main photograph crop" photo={value.hero} value={value.hero.position} onChange={(position) => setFigure('hero', { position })} frames={value.teaser?.src ? HERO_FRAMES.slice(0, 1) : HERO_FRAMES} error={errors['hero.position']} />
              ) : null}
              <WordsField id={`${uid}hero-title`} name="hero.title" label="Photograph title" hint="Shown in italics before the caption." value={value.hero.title ?? ''} onChange={(title) => setFigure('hero', { title: title || undefined })} error={errors['hero.title']} max={80} optional />
              <WordsField id={`${uid}hero-caption`} name="hero.caption" label="Photograph caption" value={value.hero.caption ?? ''} onChange={(caption) => setFigure('hero', { caption: caption || undefined })} error={errors['hero.caption']} multiline rows={2} max={300} optional />
              <SideOptions
                id={`${uid}hero-side`}
                what="the photograph’s title and caption"
                wordings={[
                  { label: 'the photograph title', value: value.hero.titleOneSide, onChange: (titleOneSide) => setFigure('hero', { titleOneSide }), path: 'hero.titleOneSide', errors: { women: errors['hero.titleOneSide.women'], men: errors['hero.titleOneSide.men'] }, max: 80 },
                  { label: 'the photograph caption', value: value.hero.captionOneSide, onChange: (captionOneSide) => setFigure('hero', { captionOneSide }), path: 'hero.captionOneSide', errors: { women: errors['hero.captionOneSide.women'], men: errors['hero.captionOneSide.men'] }, multiline: true, max: 300 },
                ]}
              />
            </div>

            <div className={styles.group}>
              <PhotoPicker
                legend="Card photograph"
                value={value.teaser?.src ? { src: value.teaser.src, width: value.teaser.width, height: value.teaser.height, alt: value.teaser.alt } : null}
                onChange={(photo) => set({ teaser: (photo ? { ...figure('teaser'), ...figureFrom(photo, figure('teaser')) } : undefined) as StoryDocument['teaser'] })}
                errors={{ src: errors['teaser.src'] ?? errors['teaser.width'], alt: errors['teaser.alt'] }}
                canUpload={canUpload && !readOnly}
                optional
                name="teaser"
              />
              {value.teaser?.src ? <CropPicker legend="Card photograph crop" photo={value.teaser} value={value.teaser.position} onChange={(position) => setFigure('teaser', { position })} frames={CARD_FRAMES} error={errors['teaser.position']} /> : null}
              <p className={styles.note}>Leave blank to use the main photograph on journal cards.</p>
            </div>
          </fieldset>
        </ToolsContext.Provider>

        <div>
          <BlockEditor
            legend="Sections"
            hint="Text, headings, photographs, quotes and products, in order. Open a section to edit it."
            blocks={value.blocks as Block[]}
            onChange={(blocks, order) => {
              reorder('blocks', order)
              set({ blocks: blocks as StoryDocument['blocks'] })
            }}
            errors={errors}
            answer={form.result}
            name="blocks"
            variant="story"
            facts={facts}
            linkChoices={linkChoices}
            products={props.products}
            canUpload={canUpload}
            readOnly={Boolean(readOnly)}
          />
          <p className={styles.readTime} aria-live="polite">
            Reading time: {readTimeLabel(minutes)}, calculated automatically.
          </p>
        </div>

        <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
          <legend className="visually-hidden">Shop the story and Read next</legend>
          <div className={styles.group}>
            <ProductPicker
              legend="Shop the story"
              hint="Up to six products, in order, shown below the story with a Shop all link. Optional."
              value={picked}
              onChange={(products, order) => {
                reorder('productSlugs', order)
                setChosen((current) => ({ ...current, ...Object.fromEntries(products.map((p) => [p.slug, p])) }))
                set({ productSlugs: products.map((p) => p.slug) })
              }}
              max={6}
              error={errors.productSlugs}
              itemErrors={Object.fromEntries(Object.entries(errors).flatMap(([path, message]) => (/^productSlugs\.\d+$/.test(path) ? [[path.split('.')[1]!, message]] : [])))}
            />
          </div>
          <div className={styles.group}>
            <Field id={`${uid}read-next`} label="Read next" hint="The story suggested at the end. If the one you choose is unpublished, the newest other story is shown." error={errors.readNext}>
              {(p) => (
                <Select {...p} name="readNext" value={value.readNext ?? ''} onChange={(e) => set({ readNext: e.target.value || undefined })}>
                  <option value="">The newest other story</option>
                  {value.readNext && !stories.some((s) => s.slug === value.readNext) ? <option value={value.readNext}>{value.readNext} (not published)</option> : null}
                  {stories.map((s) => (
                    <option key={s.slug} value={s.slug}>
                      {s.title}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        </fieldset>

        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={labelFor} />
        {readOnly ? null : <ToFinish id={`${uid}finish`} problems={toFinish} labelFor={(path) => sectionFieldLabel(sent.blocks as Block[], path) ?? labelFor(path)} />}
      </OfficeForm>

      <DraftBar
        form={FORM}
        kept
        version={doc.version}
        edited={doc.edited}
        state={adding ? 'New story. Not visible to customers until it is published.' : props.state}
        drafts
        hasDraft={props.hasDraft}
        previewHref={id ? `/admin/preview/stories/${id}` : null}
        toFinish={{ id: `${uid}finish`, count: Object.keys(toFinish).length }}
        pending={working}
        intent={intent}
        discard={id && props.isPublished ? { action: discardStoryDraftAction, hidden: { id: String(id), version: String(doc.version) } } : undefined}
        schedule={{ at: props.scheduledAt, offered: value.date > istDay() ? `${value.date}T10:00` : undefined, error: errors.publishAt, cancel: id ? { action: unscheduleStoryAction, hidden: { id: String(id), version: String(doc.version) } } : undefined }}
        readOnly={readOnly}
      />

      {id && !readOnly ? <Duplicate what="story" id={id} action={duplicateStoryAction} /> : null}

      {id && storedSlug && !readOnly ? (
        <TakeOff
          what="story"
          href={`/journal/${storedSlug}`}
          where="the journal"
          isPublished={props.isPublished}
          linkedFrom={linkedFrom}
          hidden={{ id: String(id), version: String(doc.version) }}
          unpublish={unpublishStoryAction}
          onUnpublished={doc.moved}
          remove={removeStoryAction}
          listHref="/admin/site/journal"
        />
      ) : null}

      {id ? (
        <div className={styles.history}>
          <VersionHistory
            versions={history}
            of={{ kind: 'story', ref: String(id) }}
            viewHref={`/admin/preview/stories/${id}`}
            outcome="The restored version is saved as a draft."
            restore={
              readOnly
                ? undefined
                : {
                    action: restoreStoryAction,
                    hidden: { id: String(id), version: String(doc.version) },
                    onRestored: (result) => {
                      if (result.value && result.version) doc.replace(result.value as StoryDocument, result.version)
                    },
                  }
            }
          />
        </div>
      ) : null}
    </>
  )
}
