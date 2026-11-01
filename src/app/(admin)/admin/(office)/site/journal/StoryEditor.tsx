'use client'

import { useRouter } from 'next/navigation'
import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardStoryDraftAction, removeStoryAction, restoreStoryAction, saveStoryAction, unpublishStoryAction, type StoryActionResult } from '@/app/actions/admin/site/stories'
import { blocksFor, readingMinutes, readTimeLabel } from '@/content/text'
import type { Block, Figure } from '@/content/types'
import { anchorFor } from '@/lib/site/block-editing'
import { JOURNAL_CATEGORIES, JOURNAL_THEMES, type StoryDocument } from '@/lib/site/content'
import { checkCopy, META_MAX } from '@/lib/site/copy-checks'
import { storyFields } from '@/lib/site/copy-fields'
import { resolveFacts, withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import type { ShopState } from '@/lib/sides'
import type { HistoryRow } from '@/lib/site/versions'
import type { PickedProduct } from '@/server/admin/site/products'
import type { StoryOption } from '@/server/admin/site/written'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { BlockEditor, SideOptions, ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { ProductPicker } from '@/ui/admin/ProductPicker'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { TakeOff, useShiftingErrors } from '../pages/editor-parts'
import styles from '../pages/pages.module.css'

const LABELS: Record<string, string> = {
  title: 'Title',
  description: 'Description for search engines',
  standfirst: 'Standfirst',
  category: 'Kind of story',
  side: 'Journal',
  author: 'Written by',
  photographer: 'Photographs by',
  date: 'Date',
  'hero.src': 'Photograph at the top',
  'hero.alt': 'Description of the photograph at the top',
  'hero.title': 'Title of the photograph at the top',
  'hero.caption': 'Caption of the photograph at the top',
  'hero.titleOneSide.women': 'Title of the photograph at the top, women only',
  'hero.titleOneSide.men': 'Title of the photograph at the top, men only',
  'hero.captionOneSide.women': 'Caption of the photograph at the top, women only',
  'hero.captionOneSide.men': 'Caption of the photograph at the top, men only',
  'teaser.src': 'Photograph on the journal’s cards',
  'teaser.alt': 'Description of the card’s photograph',
  readNext: 'Read next',
  slug: 'Address',
}

const labelFor = (path: string) => LABELS[path] ?? (path.startsWith('productSlugs') ? 'Shop the story' : path)

const THEME_LABELS: Record<(typeof JOURNAL_THEMES)[number], string> = {
  slate: 'Slate: a cool grey',
  sage: 'Sage: a soft green',
  rust: 'Rust: a warm brown',
}

const SIDE_LABELS = { both: 'Women and men', women: 'Women’s journal', men: 'Men’s journal' } as const

/** The story as sent: the card's photograph left out when none is chosen. */
function cleaned(value: StoryDocument): StoryDocument {
  return {
    ...value,
    photographer: value.photographer?.trim() ? value.photographer : undefined,
    teaser: value.teaser?.src ? value.teaser : undefined,
    theme: value.theme || undefined,
  } as StoryDocument
}

export interface StoryEditorProps {
  /** Null while adding a story: the first save adds it. */
  id: number | null
  slug: string | null
  value: StoryDocument
  version: number
  state: string
  hasDraft: boolean
  isPublished: boolean
  facts: readonly FactOption[]
  paths: readonly string[]
  products: Record<string, PickedProduct>
  /** The stories on the journal it can offer as Read next. */
  stories: readonly StoryOption[]
  history: readonly HistoryRow[]
  linkedFrom: readonly { label: string; officeHref: string }[]
  /** What the shop sells now: the reading time is worked out from what shows. */
  shopState: ShopState
  readOnly: string | null
  canUpload: boolean
}

/**
 * A journal story's editor (Site, Journal): its address, title, description for search engines,
 * standfirst, kind, journal, byline, date, the photograph at the top (and the cards' own, if
 * different), the seasonal ground, the sections (BlockEditor, everything in the house serif),
 * Shop the story and Read next, with the reading time worked out as the shop does. Drafts, Preview,
 * Publish, versions, and taking it off the journal, as for pages.
 */
export function StoryEditor(props: StoryEditorProps) {
  const { id, slug: storedSlug, facts, paths, stories, history, linkedFrom, readOnly, canUpload } = props
  // Ids made for this editor: the office keeps a page it left mounted but hidden (Cache Components), so a fixed id would be on the page twice and the bar's buttons could send the hidden form.
  const uid = useId()
  const FORM = `${uid}form`
  const router = useRouter()
  const doc = useDocumentState(props.value, props.version)
  const { value, setValue } = doc
  const [slug, setSlug] = useState('')
  const [slugTyped, setSlugTyped] = useState(false)
  const [intent, setIntent] = useState<DraftIntent | null>(null)
  // The products known by address (their cards); Shop the story is worked out from the story's own list, so a restored version shows its own.
  const [known, setKnown] = useState<Record<string, PickedProduct>>(props.products)
  const adding = id === null

  const form = useAdminForm<StoryActionResult>(saveStoryAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
      if (adding && result.id) router.replace(`/admin/site/journal/${result.id}`)
    },
  })
  const { errors, reorder } = useShiftingErrors(form.errors, form.result)
  const failed = form.result && !form.result.ok ? form.result : null

  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const sent = cleaned(value)
  const notes = useMemo(
    () => checkCopy(storyFields(sent), { facts: values, sitePaths: { paths } }).notes.filter((n) => !n.path.startsWith('blocks.')),
    [sent, values, paths],
  )
  const set = (next: Partial<StoryDocument>) => setValue((current) => ({ ...current, ...next }))
  const picked: PickedProduct[] = value.productSlugs.map(
    (slug) => known[slug] ?? { slug, name: slug, fabricLine: '', price: 0 as PickedProduct['price'], side: 'unisex', image: null, inShop: false },
  )
  const descriptionLength = withFacts(value.description, values).length
  const minutes = readingMinutes(blocksFor(resolveFacts(value.blocks as Block[], values), props.shopState))
  const shownSlug = slugTyped ? slug : anchorFor(value.title || '') === 'section' ? '' : anchorFor(value.title || '')

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    setIntent(submitter?.value === 'publish' ? 'publish' : 'draft')
    form.onSubmit(event)
  }

  const tools = { idBase: uid, name: '', facts, values, paths, canUpload, readOnly: Boolean(readOnly), variant: 'story' as const, products: props.products, rememberProduct: () => {} }
  const figure = (part: 'hero' | 'teaser') => (value[part] as Figure | undefined) ?? { src: '', alt: '' }
  const setFigure = (part: 'hero' | 'teaser', next: Partial<Figure>) => set({ [part]: { ...figure(part), ...next } } as Partial<StoryDocument>)

  return (
    <>
      <form id={FORM} onSubmit={onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="version" value={doc.version} />
        {id ? <input type="hidden" name="id" value={id} /> : null}
        {adding ? <input type="hidden" name="slug" value={shownSlug} /> : null}
        <input type="hidden" name="value" value={JSON.stringify(sent)} />

        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">The story</legend>

            <div className={styles.group}>
              {adding ? (
                <Field id={`${uid}slug`} label="Address" hint="Worked out from the title. It cannot change once the story is added, so links to it keep working." error={errors.slug}>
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
                        aria-label="Address, after /journal/"
                        onChange={(e) => {
                          setSlugTyped(true)
                          setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))
                        }}
                      />
                    </span>
                  )}
                </Field>
              ) : (
                <p className={styles.addressLine}>
                  <span>Address</span>
                  <span className={styles.addressValue}>/journal/{storedSlug}</span>
                  <span className={styles.note}>Fixed once the story was added, so links to it keep working.</span>
                </p>
              )}
            </div>

            <div className={styles.group}>
              <WordsField id={`${uid}title`} name="title" label="Title" hint="Set large in the house typeface, which has no rupee sign: no amounts." value={value.title} onChange={(title) => set({ title })} error={errors.title} max={100} serif />
              <WordsField id={`${uid}standfirst`} name="standfirst" label="Standfirst" hint="The line in italic under the title, and on the journal’s cards." value={value.standfirst} onChange={(standfirst) => set({ standfirst })} error={errors.standfirst} multiline rows={2} max={300} serif />
            </div>

            <div className={styles.group}>
              <WordsField
                id={`${uid}description`}
                name="description"
                label="Description for search engines"
                hint="One or two plain sentences that search engines and link previews show."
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
            </div>

            <div className={styles.group}>
              <div className={styles.pair}>
                <Field id={`${uid}category`} label="Kind of story" hint="Shown above the title." error={errors.category}>
                  {(p) => (
                    <Select {...p} name="category" value={value.category} onChange={(e) => set({ category: e.target.value as StoryDocument['category'] })}>
                      {JOURNAL_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field id={`${uid}side`} label="Journal" hint="Women’s or Men’s journal, or both. While the shop sells one side, a story for the other is hidden." error={errors.side}>
                  {(p) => (
                    <Select {...p} name="side" value={value.side} onChange={(e) => set({ side: e.target.value as StoryDocument['side'] })}>
                      {(['both', 'women', 'men'] as const).map((s) => (
                        <option key={s} value={s}>
                          {SIDE_LABELS[s]}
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
                <Field id={`${uid}date`} label="Date" hint="The journal lists stories newest first by this date." error={errors.date}>
                  {(p) => <TextInput {...p} name="date" type="date" value={value.date} onChange={(e) => set({ date: e.target.value as StoryDocument['date'] })} />}
                </Field>
                <Field id={`${uid}theme`} label="Seasonal ground" optional hint="The page’s background colour, taken from the photographs." error={errors.theme}>
                  {(p) => (
                    <Select {...p} name="theme" value={value.theme ?? ''} onChange={(e) => set({ theme: (e.target.value || undefined) as StoryDocument['theme'] })}>
                      <option value="">None: the shop’s own ground</option>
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
                legend="Photograph at the top"
                value={value.hero.src ? { src: value.hero.src, width: value.hero.width, height: value.hero.height, alt: value.hero.alt } : null}
                onChange={(photo) => setFigure('hero', photo ? { src: photo.src, width: photo.width, height: photo.height, alt: photo.alt } : { src: '', width: undefined, height: undefined, alt: '' })}
                errors={{ src: errors['hero.src'] ?? errors['hero.width'], alt: errors['hero.alt'] }}
                canUpload={canUpload && !readOnly}
                name="hero"
              />
              <WordsField id={`${uid}hero-title`} name="hero.title" label="Its title" hint="In italic before the caption." value={value.hero.title ?? ''} onChange={(title) => setFigure('hero', { title: title || undefined })} error={errors['hero.title']} max={80} serif optional />
              <WordsField id={`${uid}hero-caption`} name="hero.caption" label="Its caption" value={value.hero.caption ?? ''} onChange={(caption) => setFigure('hero', { caption: caption || undefined })} error={errors['hero.caption']} multiline rows={2} max={300} serif optional />
              <SideOptions
                id={`${uid}hero-side`}
                what="the photograph’s words"
                wordings={[
                  { label: 'its title', value: value.hero.titleOneSide, onChange: (titleOneSide) => setFigure('hero', { titleOneSide }), path: 'hero.titleOneSide', errors: { women: errors['hero.titleOneSide.women'], men: errors['hero.titleOneSide.men'] }, max: 80, serif: true },
                  { label: 'its caption', value: value.hero.captionOneSide, onChange: (captionOneSide) => setFigure('hero', { captionOneSide }), path: 'hero.captionOneSide', errors: { women: errors['hero.captionOneSide.women'], men: errors['hero.captionOneSide.men'] }, multiline: true, max: 300, serif: true },
                ]}
              />
            </div>

            <div className={styles.group}>
              <PhotoPicker
                legend="Photograph on the journal’s cards"
                value={value.teaser?.src ? { src: value.teaser.src, width: value.teaser.width, height: value.teaser.height, alt: value.teaser.alt } : null}
                onChange={(photo) => set({ teaser: (photo ? { src: photo.src, width: photo.width, height: photo.height, alt: photo.alt } : undefined) as StoryDocument['teaser'] })}
                errors={{ src: errors['teaser.src'] ?? errors['teaser.width'], alt: errors['teaser.alt'] }}
                canUpload={canUpload && !readOnly}
                optional
                name="teaser"
              />
              <p className={styles.note}>Leave it out to use the photograph at the top on the cards too.</p>
            </div>
          </fieldset>
        </ToolsContext.Provider>

        <div>
          <BlockEditor
            legend="Sections"
            hint="The story’s words, headings, photographs, quotes and products, in order. Everything is set in the house typeface, so no amounts. Open a section to change it."
            blocks={value.blocks as Block[]}
            onChange={(blocks, order) => {
              reorder('blocks', order)
              set({ blocks: blocks as StoryDocument['blocks'] })
            }}
            errors={errors}
            name="blocks"
            variant="story"
            facts={facts}
            paths={paths}
            products={props.products}
            canUpload={canUpload}
            readOnly={Boolean(readOnly)}
          />
          <p className={styles.readTime} aria-live="polite">
            On the journal: {readTimeLabel(minutes)}, worked out from the words and photographs as the shop does.
          </p>
        </div>

        <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
          <legend className="visually-hidden">Shop the story and Read next</legend>
          <div className={styles.group}>
            <ProductPicker
              legend="Shop the story"
              hint="Up to six pieces, in order, under the story with Shop all. Leave it empty for a story without products."
              value={picked}
              onChange={(products, order) => {
                reorder('productSlugs', order)
                setKnown((current) => ({ ...current, ...Object.fromEntries(products.map((p) => [p.slug, p])) }))
                set({ productSlugs: products.map((p) => p.slug) })
              }}
              max={6}
              error={errors.productSlugs}
              itemErrors={Object.fromEntries(Object.entries(errors).flatMap(([path, message]) => (/^productSlugs\.\d+$/.test(path) ? [[path.split('.')[1]!, message]] : [])))}
            />
          </div>
          <div className={styles.group}>
            <Field id={`${uid}read-next`} label="Read next" hint="The story offered at the end. Should it leave the journal, the newest other story takes its place." error={errors.readNext}>
              {(p) => (
                <Select {...p} name="readNext" value={value.readNext} onChange={(e) => set({ readNext: e.target.value })}>
                  {stories.some((s) => s.slug === value.readNext) ? null : <option value={value.readNext}>{value.readNext ? `${value.readNext} (not on the journal)` : 'Choose a story'}</option>}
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
      </form>

      <DraftBar
        form={FORM}
        version={doc.version}
        state={adding ? 'A new story: not on the journal until you publish it.' : props.state}
        drafts
        hasDraft={props.hasDraft}
        previewHref={id ? `/admin/preview/stories/${id}` : undefined}
        pending={form.pending}
        intent={intent}
        discard={id ? { action: discardStoryDraftAction, hidden: { id: String(id), version: String(doc.version) } } : undefined}
        readOnly={readOnly}
      />

      {id && storedSlug && !readOnly ? (
        <TakeOff
          what="story"
          href={`/journal/${storedSlug}`}
          where="the journal"
          isPublished={props.isPublished}
          linkedFrom={linkedFrom}
          hidden={{ id: String(id), version: String(doc.version) }}
          unpublish={unpublishStoryAction}
          remove={removeStoryAction}
          listHref="/admin/site/journal"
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
