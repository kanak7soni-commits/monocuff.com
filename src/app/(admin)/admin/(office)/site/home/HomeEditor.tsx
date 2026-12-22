'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import type { HomeDocument, HomeSection } from '@/lib/site/content'
import { checkCopy, META_MAX } from '@/lib/site/copy-checks'
import { homeFields } from '@/lib/site/copy-fields'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import { homeKey, homeSections, journalBand, SECTION_NAMES } from '@/lib/site/home'
import type { Side } from '@/lib/sides'
import type { HistoryRow } from '@/lib/site/versions'
import type { CategoryChoice, FabricChoice, StoryChoice } from '@/server/admin/site/home-editors'
import type { PickedProduct } from '@/server/admin/site/products'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { CropPicker } from '@/ui/admin/CropPicker'
import { ConflictNotice, DraftBar, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { LinkField } from '@/ui/admin/LinkField'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { ProductPicker } from '@/ui/admin/ProductPicker'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Button } from '@/ui/Button'
import { Switch } from '@/ui/Switch'
import { toast } from '@/ui/Toast'
import { useShiftingErrors } from '../pages/editor-parts'
import { ChalkChoice, HeadlinePreview, markEdited, OneSideDisclosure, Part, SearchPreview } from './parts'
import { CategoriesFields, FabricFields, itemErrors, ItemsFields, JournalFields, MakingFields, ServicesFields, WordsFields, type SectionTools } from './section-fields'
import { SectionsList } from './SectionsList'
import styles from './editor.module.css'

const LABELS: Record<string, string> = {
  title: 'Title',
  description: 'Description for search engines',
  'hero.src': 'Photograph on tablets and computers',
  'hero.alt': 'Description of the photograph',
  'phoneHero.src': 'Photograph on phones',
  'phoneHero.alt': 'Description of the phone photograph',
  heroTitle: 'Photograph caption',
  label: 'Label above the headline',
  'headline.text': 'Headline',
  'headline.chalk': 'Underlined word',
  intro: 'Paragraph',
  'introOneSide.men': 'Paragraph for men’s clothing only',
  'primary.label': 'Button text',
  'primary.href': 'Button address',
  'secondary.label': 'Second link text',
  'secondary.href': 'Second link address',
  'categoryFeature.slug': 'Shop by category: photograph',
  fabric: 'Featured fabric',
  'making.title': 'Why choose us: title',
  'services.title': 'Services: title',
  'services.sentence': 'Services: size assistance',
  'services.whatsappLink': 'Services: WhatsApp link',
  'services.delivery.name': 'Services: delivery heading',
  'services.delivery.text': 'Services: delivery text',
  'services.returns.name': 'Services: returns heading',
  'services.returns.text': 'Services: returns text',
}

/** What the fields of an added section are called. */
const SECTION_FIELDS: Record<string, string> = {
  heading: 'heading',
  text: 'text',
  'primary.label': 'first link text',
  'primary.href': 'first link address',
  'secondary.label': 'second link text',
  'secondary.href': 'second link address',
  'link.label': 'link text',
  'link.href': 'link address',
  'photo.alt': 'description of the photograph',
  category: 'category',
}

/** What a field is called, for the notes under the form ("Picture and words, “Diwali”: heading"). */
function labelFor(path: string, sections: readonly HomeSection[]): string {
  if (LABELS[path]) return LABELS[path]
  if (path.startsWith('look')) return 'Shop the look'
  if (path.startsWith('journal')) return 'Journal stories'
  if (path.startsWith('secondaryOneSide')) return 'Second link for men’s clothing only'
  const fact = /^making\.facts\.(\d)\.(title|text)$/.exec(path)
  if (fact) return `Why choose us: point ${Number(fact[1]) + 1}, ${fact[2] === 'title' ? 'heading' : 'text'}`
  const [, at, field = ''] = /^sections\.(\d+)\.(.+)$/.exec(path) ?? []
  const section = at ? sections[Number(at)] : undefined
  if (section) {
    const heading = 'heading' in section && section.heading ? `, “${section.heading}”` : ''
    return `${SECTION_NAMES[section.type]}${heading}: ${SECTION_FIELDS[field] ?? 'products'}`
  }
  return path
}

/** Where the problems of the shop's own sections are, by the document's parts that hold their words and picks. */
const OWN_PART = { categories: 'categoryFeature', fabric: 'fabric', making: 'making', services: 'services', journal: 'journal' } as const

/** The product a list names, from what the page knows of it (a placeholder until the server sends it). */
function productFor(known: Record<string, PickedProduct>, slug: string): PickedProduct {
  return known[slug] ?? { slug, name: slug, fabricLine: '', price: 0 as PickedProduct['price'], side: 'unisex', image: null, inShop: false, hiddenWith: null }
}

/**
 * The value as sent: the one-side words, and a label above the headline left empty (it then names the
 * season), left out where nothing is written; and of a row of items, only the choice in use.
 */
function cleaned(value: HomeDocument): HomeDocument {
  const intro = value.introOneSide
  const link = value.secondaryOneSide
  const hasLink = (l?: { label: string; href: string }) => Boolean(l && (l.label.trim() || l.href.trim()))
  return {
    ...value,
    label: value.label?.trim() ? value.label : undefined,
    introOneSide: intro?.women?.trim() || intro?.men?.trim() ? intro : undefined,
    secondaryOneSide: hasLink(link?.women) || hasLink(link?.men) ? link : undefined,
    sections: value.sections?.map((section) => (section.type !== 'items' ? section : section.from === 'picked' ? { ...section, category: undefined } : { ...section, products: [] })),
  }
}

export interface HomeEditorProps {
  side: Side
  value: HomeDocument
  version: number
  state: string
  hasDraft: boolean
  facts: readonly FactOption[]
  paths: readonly string[]
  products: Record<string, PickedProduct>
  stories: readonly StoryChoice[]
  /** Every fabric, for the featured fabric. */
  fabrics: readonly FabricChoice[]
  /** Every category, for a row of its newest items. */
  categories: readonly CategoryChoice[]
  /** The season, which the label above the headline names while it is left empty. */
  season: string
  storeName: string
  history: readonly HistoryRow[]
  readOnly: string | null
  canUpload: boolean
}

/**
 * The home page (Site, Home page), everything on it in the order the page shows it: the first screen
 * (the main photograph and Shop the look; the label above the headline, the headline with its
 * stitch-marked word, the paragraph and links, with their words while the shop sells this side only;
 * New in), the sections below it, each shown, hidden, moved and changed in one list, and the words
 * search engines show. Stitchford has no gifting season (STITCHFORD.md §8), so there are no gifts to
 * choose. One draft until published; Preview shows the real home page with it.
 */
export function HomeEditor(props: HomeEditorProps) {
  const { side, facts, paths, readOnly, canUpload } = props
  const key = homeKey(side)
  const uid = useId()
  const FORM = `${uid}form`
  const doc = useDocumentState(props.value, props.version)
  const { value, setValue } = doc
  const [intent, setIntent] = useState<DraftIntent | null>(null)
  const [known, setKnown] = useState<Record<string, PickedProduct>>(props.products)
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const { errors, reorder } = useShiftingErrors(form.errors, form.result)
  const failed = form.result && !form.result.ok ? form.result : null
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const sent = cleaned(value)
  const notes = useMemo(() => checkCopy(homeFields(sent), { facts: values, sitePaths: { paths } }).notes, [sent, values, paths])
  const set = (next: Partial<HomeDocument>) => {
    setValue((current) => ({ ...current, ...next }))
    markEdited(FORM)
  }
  const remember = (list: readonly PickedProduct[]) => setKnown((current) => ({ ...current, ...Object.fromEntries(list.map((p) => [p.slug, p])) }))
  const sideName = side === 'men' ? 'men’s' : 'women’s'
  const descriptionLength = withFacts(value.description, values).length
  // Opened through homeWithDefaults, so every section is in the list; a version restored may be older.
  const sections = homeSections(value.sections)
  const linkErrors = (path: string) => ({ label: errors[`${path}.label`], href: errors[`${path}.href`] })

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    setIntent(submitter?.value === 'publish' ? 'publish' : 'draft')
    form.onSubmit(event)
  }

  const setSections = (next: HomeSection[], order: number[]) => {
    reorder('sections', order)
    set({ sections: next })
  }
  const hasProblem = (section: HomeSection, index: number) => {
    const part = section.type === 'words' || section.type === 'items' ? `sections.${index}` : OWN_PART[section.type]
    return Object.keys(errors).some((path) => path === part || path.startsWith(`${part}.`))
  }

  /** What each section shows now, beside its name in the list. */
  function excerpt(section: HomeSection): string {
    switch (section.type) {
      case 'categories':
        return 'All categories with published products'
      case 'fabric':
        return props.fabrics.find((f) => f.slug === value.fabric)?.name ?? 'First fabric with published products'
      case 'making':
        return withFacts(value.making?.title ?? '', values)
      case 'services':
        return withFacts(value.services?.title ?? '', values)
      case 'journal': {
        const { lead, rows } = journalBand(value.journal, props.stories, side)
        return lead ? [lead, ...rows].map((story) => story.title).join(', ') : 'No published stories'
      }
      default:
        return withFacts(section.heading, values) || 'No heading yet'
    }
  }

  const sectionTools: SectionTools = {
    value,
    set,
    errors,
    reorder,
    productFor: (slug) => productFor(known, slug),
    remember,
    paths,
    facts,
    canUpload: canUpload && !readOnly,
    readOnly: Boolean(readOnly),
  }

  function fieldsOf(section: HomeSection, index: number, update: (next: HomeSection) => void) {
    const at = `sections.${index}`
    switch (section.type) {
      case 'categories':
        return <CategoriesFields tools={sectionTools} />
      case 'fabric':
        return <FabricFields tools={sectionTools} fabrics={props.fabrics} />
      case 'making':
        return value.making ? <MakingFields making={value.making} tools={sectionTools} /> : null
      case 'services':
        return value.services ? <ServicesFields services={value.services} tools={sectionTools} /> : null
      case 'journal':
        return <JournalFields side={side} stories={props.stories} tools={sectionTools} />
      case 'words':
        return <WordsFields section={section} at={at} update={update} tools={sectionTools} />
      case 'items':
        return <ItemsFields section={section} at={at} update={update} tools={sectionTools} categories={props.categories} />
    }
  }

  const tools = { idBase: uid, name: '', facts, values, paths, canUpload, readOnly: Boolean(readOnly), variant: 'page' as const, products: {}, rememberProduct: () => {} }

  return (
    <>
      <form id={FORM} onSubmit={onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="key" value={key} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(sent)} />
        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">Home page</legend>

            <Part id={`${uid}hero`} title="Main photograph" hint="Shown beside the headline in portrait (4 : 5), and as a wide photograph on phones. The caption adds the model’s height and size and the photographer’s name.">
              <PhotoPicker
                legend="Photograph on tablets and computers"
                value={value.hero.src ? value.hero : null}
                onChange={(photo) => set({ hero: { src: photo?.src ?? '', width: photo?.width, height: photo?.height, alt: photo?.alt ?? '', position: photo?.src === value.hero.src ? value.hero.position : undefined } })}
                errors={{ src: errors['hero.src'], alt: errors['hero.alt'] }}
                canUpload={canUpload && !readOnly}
                name="hero"
              />
              <CropPicker
                legend="Crop position"
                photo={value.hero.src ? value.hero : null}
                value={value.hero.position}
                onChange={(position) => set({ hero: { ...value.hero, position } })}
                frames={[{ label: 'Tablets and computers', aspect: 4 / 5 }]}
                error={errors['hero.position']}
              />
              <PhotoPicker
                legend="Photograph on phones"
                value={value.phoneHero.src ? value.phoneHero : null}
                onChange={(photo) => set({ phoneHero: { src: photo?.src ?? '', width: photo?.width, height: photo?.height, alt: photo?.alt ?? '', position: photo?.src === value.phoneHero.src ? value.phoneHero.position : undefined } })}
                errors={{ src: errors['phoneHero.src'], alt: errors['phoneHero.alt'] }}
                canUpload={canUpload && !readOnly}
                name="phoneHero"
              />
              {value.phoneHero.src !== value.hero.src && value.hero.src && !readOnly ? (
                <div>
                  <Button type="button" variant="text" onClick={() => set({ phoneHero: { ...value.hero, position: value.phoneHero.position } })}>
                    Use the same photograph on phones
                  </Button>
                </div>
              ) : null}
              <CropPicker
                legend="Crop position on phones"
                photo={value.phoneHero.src ? value.phoneHero : null}
                value={value.phoneHero.position}
                onChange={(position) => set({ phoneHero: { ...value.phoneHero, position } })}
                frames={[{ label: 'Phones', aspect: 390 / 230 }]}
                error={errors['phoneHero.position']}
              />
              <WordsField
                id={`${uid}hero-title`}
                name="heroTitle"
                label="Photograph caption"
                hint="What the photograph shows, for example The Oxford Shirt in sky."
                value={value.heroTitle}
                onChange={(heroTitle) => set({ heroTitle })}
                error={errors.heroTitle}
                max={100}
              />
              <ProductPicker
                legend="Shop the look"
                hint="Up to four products worn in the photograph, in order. The model’s height and size come from the first published product. Leave empty if the photograph shows no products."
                value={value.look.map((slug) => productFor(known, slug))}
                onChange={(list, order) => {
                  reorder('look', order)
                  remember(list)
                  set({ look: list.map((p) => p.slug) })
                }}
                max={4}
                error={errors.look}
                itemErrors={itemErrors(errors, 'look')}
              />
            </Part>

            <Part id={`${uid}headline`} title="Headline and paragraph" hint="Shown beside the photograph on tablets and computers, and below it on phones.">
              <WordsField
                id={`${uid}label`}
                name="label"
                label="Label above the headline"
                hint={`Short text in small capitals, for example Made in India. Leave empty to show the season from Settings, Store details: ${props.season}.`}
                value={value.label ?? ''}
                onChange={(label) => set({ label })}
                error={errors.label}
                max={30}
                optional
              />
              <WordsField id={`${uid}headline-text`} name="headline.text" label="Headline" value={value.headline.text} onChange={(text) => set({ headline: { ...value.headline, text } })} error={errors['headline.text']} max={60} />
              <ChalkChoice text={value.headline.text} value={value.headline.chalk} onChange={(chalk) => set({ headline: { ...value.headline, chalk } })} error={errors['headline.chalk']} disabled={Boolean(readOnly)} />
              <HeadlinePreview text={value.headline.text} chalk={value.headline.chalk} />
              <WordsField id={`${uid}intro`} name="intro" label="Paragraph" value={value.intro} onChange={(intro) => set({ intro })} error={errors.intro} multiline rows={4} max={600} />
              <OneSideDisclosure side={side} what="paragraph" written={Boolean(value.introOneSide?.[side])} problem={Boolean(errors[`introOneSide.${side}`])}>
                <WordsField
                  id={`${uid}intro-one`}
                  name={`introOneSide.${side}`}
                  label={`Paragraph while the shop sells ${sideName} clothing only`}
                  hint="Shown instead of the paragraph above. Leave empty to use the main paragraph."
                  value={value.introOneSide?.[side] ?? ''}
                  onChange={(text) => set({ introOneSide: { ...value.introOneSide, [side]: text } })}
                  error={errors[`introOneSide.${side}`]}
                  multiline
                  rows={4}
                  max={600}
                  optional
                />
              </OneSideDisclosure>
              <LinkField legend="Button" value={value.primary} onChange={(primary) => set({ primary })} paths={paths} facts={facts} errors={linkErrors('primary')} labelHint="For example Shop Oxford shirts. If the linked page is unpublished, the button changes to Shop new arrivals." />
              <LinkField legend="Second link" value={value.secondary} onChange={(secondary) => set({ secondary })} paths={paths} facts={facts} errors={linkErrors('secondary')} labelHint="Shown beside the button, for example Find your size. Hidden if the linked page is unpublished." />
              <OneSideDisclosure side={side} what="second link" written={Boolean(value.secondaryOneSide?.[side])} problem={Boolean(errors[`secondaryOneSide.${side}.label`] || errors[`secondaryOneSide.${side}.href`])}>
                <LinkField
                  legend={`Second link while the shop sells ${sideName} clothing only`}
                  value={value.secondaryOneSide?.[side] ?? { label: '', href: '' }}
                  onChange={(link) => set({ secondaryOneSide: { ...value.secondaryOneSide, [side]: link } })}
                  paths={paths}
                  facts={facts}
                  errors={linkErrors(`secondaryOneSide.${side}`)}
                  labelHint="Leave both fields empty to use the second link above."
                />
              </OneSideDisclosure>
            </Part>

            <Part id={`${uid}new-in`} title="New in">
              <Switch
                checked={value.newIn?.shown ?? true}
                onChange={(shown) => set({ newIn: { ...value.newIn, shown } })}
                label="Show New in"
                description="The three newest products, below the headline. Hidden while there are no new products."
              />
            </Part>

            <Part id={`${uid}sections`} title="Sections" hint="Everything below the first screen, in the order customers see it. Open a section to edit it.">
              <SectionsList
                sections={sections}
                onChange={setSections}
                excerpt={excerpt}
                hasProblem={hasProblem}
                answer={form.result}
                problems={{ list: errors.sections, at: (index) => errors[`sections.${index}`] }}
                render={fieldsOf}
                readOnly={Boolean(readOnly)}
              />
            </Part>

            <Part id={`${uid}search`} title="Search engine listing" hint="Shown in search results, shared links and the browser tab, not on the page.">
              <WordsField id={`${uid}title`} name="title" label="Title" hint={`Followed by | ${props.storeName}.`} value={value.title ?? ''} onChange={(title) => set({ title })} error={errors.title} max={60} />
              <WordsField id={`${uid}description`} name="description" label="Description for search engines" hint="One or two sentences." value={value.description} onChange={(description) => set({ description })} error={errors.description} multiline rows={3} />
              <p className={descriptionLength > META_MAX ? styles.countOver : styles.count} aria-live="polite">
                <span className="num">{descriptionLength}</span> of <span className="num">{META_MAX}</span> characters, including inserted facts{descriptionLength > META_MAX ? `: ${descriptionLength - META_MAX} too many.` : '.'}
              </p>
              <SearchPreview title={`${withFacts(value.title ?? '', values)} | ${props.storeName}`} address="/" description={withFacts(value.description, values)} />
            </Part>
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={(path) => labelFor(path, sections)} />
      </form>

      <DraftBar
        form={FORM}
        version={doc.version}
        state={props.state}
        drafts
        hasDraft={props.hasDraft}
        previewHref={`/admin/preview/home/${side}`}
        pending={form.pending}
        intent={intent}
        discard={{ action: discardDocumentDraftAction, hidden: { key, version: String(doc.version) } }}
        readOnly={readOnly}
      />

      <div className={styles.history}>
        <VersionHistory
          versions={props.history}
          outcome="The restored version is saved as a draft."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key, version: String(doc.version) },
                  onRestored: (result) => {
                    if (result.value && result.version) doc.replace(result.value as HomeDocument, result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}
