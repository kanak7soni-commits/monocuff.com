'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction, unscheduleDocumentAction } from '@/app/actions/admin/site/documents'
import { homeDocumentSchema, type HomeDocument, type HomeSection } from '@/lib/site/content'
import { checkCopy } from '@/lib/site/copy-checks'
import { homeFields } from '@/lib/site/copy-fields'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import { homeWithDefaults } from '@/lib/site/home-defaults'
import { homeKey, homeSections, journalBand, NEW_IN_COUNTS, NEW_IN_SHOWN, SECTION_NAMES, type BuiltInSection } from '@/lib/site/home'
import type { Side } from '@/lib/sides'
import type { HistoryRow } from '@/lib/site/versions'
import { siteIndexOf, type LinkChoice } from '@/lib/site/links'
import type { CategoryChoice, FabricChoice, StoryChoice } from '@/server/admin/site/home-editors'
import type { PickedProduct } from '@/server/admin/site/products'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { CropPicker } from '@/ui/admin/CropPicker'
import { ConflictNotice, DraftBar, intentOf, KeptWords, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { LinkField } from '@/ui/admin/LinkField'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { ProductPicker } from '@/ui/admin/ProductPicker'
import { ToFinish, useToFinish } from '@/ui/admin/ToFinish'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Button } from '@/ui/Button'
import { Switch } from '@/ui/Switch'
import { toast } from '@/ui/Toast'
import { useShiftingErrors } from '../pages/editor-parts'
import { ChalkChoice, EditorLink, HeadlinePreview, OneSideDisclosure, Part } from './parts'
import { CategoriesFields, Choices, CountField, FabricFields, HomeWordField, itemErrors, ItemsFields, JournalFields, MakingFields, ServicesFields, WordsFields, type SectionTools } from './section-fields'
import { SectionsList } from './SectionsList'
import styles from './editor.module.css'

const LABELS: Record<string, string> = {
  'hero.src': 'Photograph on tablets and computers',
  'hero.alt': 'Description of the photograph',
  'phoneHero.src': 'Photograph on phones',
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
  'words.look': 'Shop the look: link text',
  'words.newIn': 'New in: heading',
  'words.newInLink': 'New in: link text',
  'words.categories': 'Shop by category: heading',
  'words.fabric': 'Featured fabric: label',
  'words.fabricLink': 'Featured fabric: link to its products',
  'words.fabricsLink': 'Featured fabric: link to all fabrics',
  'words.assistance': 'Services: size assistance heading',
  'words.journal': 'Journal: heading',
  'words.journalLink': 'Journal: link text',
  'categoryFeature.slug': 'Shop by category: product',
  'categoryFeature.photo.src': 'Shop by category: photograph',
  'categoryFeature.photo.alt': 'Shop by category: description of the photograph',
  'categoryFeature.caption': 'Shop by category: caption',
  'categoryFeature.link.label': 'Shop by category: link text',
  'categoryFeature.link.href': 'Shop by category: link address',
  fabric: 'Featured fabric',
  'making.title': 'Why choose us: title',
  'making.photo.src': 'Why choose us: photograph',
  'making.photo.alt': 'Why choose us: description of the photograph',
  'services.title': 'Services: title',
  'services.assistance.text': 'Services: size assistance text',
  'services.assistance.whatsappLink': 'Services: WhatsApp link',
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

/** What a field is called, for the notes under the form ("Photograph and text, “Diwali”: heading"). */
function labelFor(path: string, sections: readonly HomeSection[]): string {
  if (LABELS[path]) return LABELS[path]
  if (path.startsWith('look')) return 'Shop the look'
  if (path.startsWith('journal')) return 'Journal stories'
  if (path.startsWith('newIn.picks')) return 'New in: products'
  if (path.startsWith('secondaryOneSide')) return 'Second link for men’s clothing only'
  const fact = /^making\.facts\.(\d)\.(title|text)$/.exec(path)
  if (fact) return `Why choose us: point ${Number(fact[1]) + 1}, ${fact[2] === 'title' ? 'heading' : 'text'}`
  const service = /^services\.rows\.(\d)\.(name|text|href)$/.exec(path)
  if (service) return `Services: service ${Number(service[1]) + 1}, ${{ name: 'heading', text: 'text', href: 'link address' }[service[2] as 'name' | 'text' | 'href']}`
  const [, at, field = ''] = /^sections\.(\d+)\.(.+)$/.exec(path) ?? []
  const section = at ? sections[Number(at)] : undefined
  if (section) {
    const heading = 'heading' in section && section.heading ? `, “${section.heading}”` : ''
    return `${SECTION_NAMES[section.type]}${heading}: ${SECTION_FIELDS[field] ?? 'products'}`
  }
  return path
}

/** Where the problems of the shop's own sections are, by the document's parts that hold their words and picks. */
const OWN_PARTS: Record<BuiltInSection, readonly string[]> = {
  categories: ['categoryFeature', 'categoryList', 'words.categories'],
  fabric: ['fabric', 'words.fabric', 'words.fabricLink', 'words.fabricsLink'],
  making: ['making'],
  services: ['services', 'words.assistance'],
  journal: ['journal', 'journalCount', 'words.journal', 'words.journalLink'],
}

/** The product a list names, from what the page knows of it (a placeholder until the server sends it). */
function productFor(known: Record<string, PickedProduct>, slug: string): PickedProduct {
  return known[slug] ?? { slug, name: slug, fabricLine: '', price: 0 as PickedProduct['price'], side: 'unisex', image: null, inShop: false, hiddenWith: null }
}

/**
 * The value as sent: links and one-side words left out where nothing is written, and of a choice
 * (what is beside the categories or the points, a row's items), only the one in use.
 */
function cleaned(value: HomeDocument): HomeDocument {
  const intro = value.introOneSide
  const link = value.secondaryOneSide
  const { categoryFeature: feature, making } = value
  const hasLink = (l?: { label: string; href: string }) => Boolean(l && (l.label.trim() || l.href.trim()))
  return {
    ...value,
    primary: hasLink(value.primary) ? value.primary : undefined,
    secondary: hasLink(value.secondary) ? value.secondary : undefined,
    introOneSide: intro?.women?.trim() || intro?.men?.trim() ? intro : undefined,
    secondaryOneSide: hasLink(link?.women) || hasLink(link?.men) ? link : undefined,
    newIn: value.newIn && { ...value.newIn, picks: value.newIn.picks?.length ? value.newIn.picks : undefined },
    categoryFeature: feature.show === 'photo' ? { ...feature, link: hasLink(feature.link) ? feature.link : undefined } : { ...feature, photo: undefined, caption: undefined, link: undefined },
    making: making && { ...making, photo: making.beside === 'photo' ? making.photo : undefined },
    sections: value.sections?.map((section) => (section.type !== 'items' ? section : section.from === 'picked' ? { ...section, category: undefined } : { ...section, products: [] })),
  }
}

const NO_LINK = { label: '', href: '' }

export interface HomeEditorProps {
  side: Side
  value: HomeDocument
  version: number
  state: string
  hasDraft: boolean
  /** When the draft goes on the shop by itself (ISO), or null. */
  scheduledAt: string | null
  facts: readonly FactOption[]
  linkChoices: readonly LinkChoice[]
  products: Record<string, PickedProduct>
  stories: readonly StoryChoice[]
  /** Every fabric, for the featured fabric. */
  fabrics: readonly FabricChoice[]
  /** Every category, for Shop by category and a row of its newest items. */
  categories: readonly CategoryChoice[]
  /** The season, which the label above the headline names to start with. */
  season: string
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
  const { side, facts, linkChoices, readOnly, canUpload } = props
  const key = homeKey(side)
  const uid = useId()
  const FORM = `${uid}form`
  const doc = useDocumentState(props.value, props.version)
  const { value, setValue } = doc
  const [intent, setIntent] = useState<DraftIntent | null>(null)
  // The products chosen on this visit; the others come with the page, and again after a version is restored or the draft discarded.
  const [chosen, setChosen] = useState<Record<string, PickedProduct>>({})
  const known = { ...props.products, ...chosen }
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const { errors, reorder } = useShiftingErrors(form.errors, form.result)
  const failed = form.result && !form.result.ok ? form.result : null
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const sent = useMemo(() => cleaned(value), [value])
  const notes = useMemo(() => checkCopy(homeFields(sent), { facts: values, sitePaths: siteIndexOf(linkChoices) }).notes, [sent, values, linkChoices])
  const toFinish = useToFinish(homeDocumentSchema, sent, { copy: homeFields, values, linkChoices })
  const set = (next: Partial<HomeDocument>) => setValue((current) => ({ ...current, ...next }))
  const remember = (list: readonly PickedProduct[]) => setChosen((current) => ({ ...current, ...Object.fromEntries(list.map((p) => [p.slug, p])) }))
  const sideName = side === 'men' ? 'men’s' : 'women’s'
  // Opened and restored through homeWithDefaults, so every section is in the list.
  const sections = homeSections(value.sections)
  const newIn = value.newIn ?? { shown: true }
  const newInPicks = newIn.picks ?? []
  const newInCount = newIn.count ?? NEW_IN_SHOWN
  // Choosing with nothing chosen yet still shows the picker, until the page is saved, restored or its draft discarded.
  const [choosing, setChoosing] = useState({ at: doc.version, on: newInPicks.length > 0 })
  const choosingNewIn = newInPicks.length > 0 || (choosing.on && choosing.at === doc.version)
  const linkErrors = (path: string) => ({ label: errors[`${path}.label`], href: errors[`${path}.href`] })

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    setIntent(intentOf(event))
    form.onSubmit(event)
  }

  const setSections = (next: HomeSection[], order: number[]) => {
    reorder('sections', order)
    set({ sections: next })
  }
  const hasProblem = (section: HomeSection, index: number) => {
    const parts = section.type === 'words' || section.type === 'items' ? [`sections.${index}`] : OWN_PARTS[section.type]
    return Object.keys(errors).some((path) => parts.some((part) => path === part || path.startsWith(`${part}.`)))
  }

  /** What each section shows now, beside its name in the list. */
  function excerpt(section: HomeSection): string {
    switch (section.type) {
      case 'categories':
        return props.categories
          .filter((c) => !c.hidden && c.products > 0 && !value.categoryList?.leftOut.includes(c.slug))
          .map((c) => c.name)
          .join(', ')
      case 'fabric':
        return props.fabrics.find((f) => f.slug === value.fabric)?.name ?? 'First fabric with published products'
      case 'making':
        return withFacts(value.making?.title ?? '', values)
      case 'services':
        return withFacts(value.services?.title ?? '', values)
      case 'journal': {
        const { lead, rows } = journalBand(value.journal, props.stories, side, value.journalCount)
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
    linkChoices,
    facts,
    canUpload: canUpload && !readOnly,
    readOnly: Boolean(readOnly),
  }

  function fieldsOf(section: HomeSection, index: number, update: (next: HomeSection) => void) {
    const at = `sections.${index}`
    switch (section.type) {
      case 'categories':
        return <CategoriesFields tools={sectionTools} categories={props.categories} />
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

  const tools = { idBase: uid, name: '', facts, values, linkChoices, canUpload, readOnly: Boolean(readOnly), variant: 'page' as const, products: {}, rememberProduct: () => {} }

  return (
    <>
      {readOnly ? null : <KeptWords id={`home.${props.side}`} doc={doc} />}
      <OfficeForm id={FORM} onSubmit={onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="key" value={key} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(sent)} />
        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">Home page</legend>

            <Part id="home-photograph" title="Main photograph" hint="On tablets and computers, shown beside the headline in portrait (4 : 5). On phones, shown above the headline and nearly square. The photographer’s name always appears below the photograph.">
              <PhotoPicker
                legend="Photograph on tablets and computers"
                value={value.hero.src ? value.hero : null}
                onChange={(photo) => {
                  const hero = { src: photo?.src ?? '', width: photo?.width, height: photo?.height, alt: photo?.alt ?? '', position: photo?.src === value.hero.src ? value.hero.position : undefined }
                  // Phones show the same photograph until another is chosen for them.
                  const phoneHero = { src: hero.src, width: hero.width, height: hero.height, position: hero.src === value.phoneHero.src ? value.phoneHero.position : undefined }
                  set({ hero, ...(value.phoneHero.src === value.hero.src ? { phoneHero } : {}) })
                }}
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
                value={value.phoneHero.src ? { ...value.phoneHero, alt: value.hero.alt } : null}
                onChange={(photo) => set({ phoneHero: { src: photo?.src ?? '', width: photo?.width, height: photo?.height, position: photo?.src === value.phoneHero.src ? value.phoneHero.position : undefined } })}
                errors={{ src: errors['phoneHero.src'] }}
                canUpload={canUpload && !readOnly}
                described={false}
                name="phoneHero"
              />
              <p className={styles.note}>
                {value.phoneHero.src === value.hero.src
                  ? 'Phones show the photograph above until you choose another. Its description also applies on phones, so please choose one of the same scene.'
                  : 'Phones show a photograph of their own. The description above also applies to it, so please choose the same photograph, or one of the same scene.'}
              </p>
              {value.phoneHero.src !== value.hero.src && value.hero.src && !readOnly ? (
                <div>
                  <Button type="button" variant="text" onClick={() => set({ phoneHero: { src: value.hero.src, width: value.hero.width, height: value.hero.height, position: undefined } })}>
                    Use the same photograph on phones
                  </Button>
                </div>
              ) : null}
              <CropPicker
                legend="Crop position on phones"
                photo={value.phoneHero.src ? value.phoneHero : null}
                value={value.phoneHero.position}
                onChange={(position) => set({ phoneHero: { ...value.phoneHero, position } })}
                frames={[{ label: 'Phones', aspect: 1 / 1.08 }]}
                error={errors['phoneHero.position']}
              />
              <WordsField
                id={`${uid}hero-title`}
                name="heroTitle"
                label="Photograph caption"
                hint="What the photograph shows, for example The Oxford Shirt in sky. Update it when you change the photograph. The model’s height and size are added after it."
                value={value.heroTitle}
                onChange={(heroTitle) => set({ heroTitle })}
                error={errors.heroTitle}
                max={100}
                optional
              />
              <ProductPicker
                legend="Shop the look"
                hint="Up to four products worn in the photograph, in order. The model’s height and size come from the first published product. Leave blank if the photograph shows no products."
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
              {value.look.length > 1 ? <HomeWordField word="look" label="Link text under the photograph" hint="Opens the products in Shop the look. The number of items is added after it." tools={sectionTools} /> : null}
            </Part>

            <Part id="home-headline" title="Headline and paragraph" hint="Shown beside the photograph on tablets and computers, and below it on phones.">
              <WordsField
                id={`${uid}label`}
                name="label"
                label="Label above the headline"
                hint={`Short text in small capitals, for example Made in India. ${'{{season}}'} shows the season from Settings, Store details: ${props.season}.`}
                value={value.label ?? ''}
                onChange={(label) => set({ label })}
                error={errors.label}
                max={30}
                optional
              />
              <WordsField id={`${uid}headline-text`} name="headline.text" label="Headline" value={value.headline.text} onChange={(text) => set({ headline: { ...value.headline, text } })} error={errors['headline.text']} max={60} />
              <ChalkChoice text={value.headline.text} value={value.headline.chalk} onChange={(chalk) => set({ headline: { ...value.headline, chalk } })} error={errors['headline.chalk']} disabled={Boolean(readOnly)} />
              <HeadlinePreview text={value.headline.text} chalk={value.headline.chalk} />
              <WordsField id={`${uid}intro`} name="intro" label="Paragraph" value={value.intro} onChange={(intro) => set({ intro })} error={errors.intro} multiline rows={4} max={600} optional />
              <OneSideDisclosure side={side} what="paragraph" written={Boolean(value.introOneSide?.[side])} problem={Boolean(errors[`introOneSide.${side}`])}>
                <WordsField
                  id={`${uid}intro-one`}
                  name={`introOneSide.${side}`}
                  label={`Paragraph while the shop sells ${sideName} clothing only`}
                  hint="Shown instead of the paragraph above. Leave blank to use the main paragraph."
                  value={value.introOneSide?.[side] ?? ''}
                  onChange={(text) => set({ introOneSide: { ...value.introOneSide, [side]: text } })}
                  error={errors[`introOneSide.${side}`]}
                  multiline
                  rows={4}
                  max={600}
                  optional
                />
              </OneSideDisclosure>
              <LinkField legend="Button" optional value={value.primary ?? NO_LINK} onChange={(primary) => set({ primary })} linkChoices={linkChoices} facts={facts} errors={linkErrors('primary')} labelHint="For example Shop Oxford shirts. If the linked page is not in the shop, the button leads to New in, or to another collection while New in is hidden." />
              <LinkField legend="Second link" optional value={value.secondary ?? NO_LINK} onChange={(secondary) => set({ secondary })} linkChoices={linkChoices} facts={facts} errors={linkErrors('secondary')} labelHint="Shown beside the button, for example Find your size. Hidden if the linked page is unpublished." />
              <OneSideDisclosure side={side} what="second link" written={Boolean(value.secondaryOneSide?.[side])} problem={Boolean(errors[`secondaryOneSide.${side}.label`] || errors[`secondaryOneSide.${side}.href`])}>
                <LinkField
                  legend={`Second link while the shop sells ${sideName} clothing only`}
                  value={value.secondaryOneSide?.[side] ?? { label: '', href: '' }}
                  onChange={(link) => set({ secondaryOneSide: { ...value.secondaryOneSide, [side]: link } })}
                  linkChoices={linkChoices}
                  facts={facts}
                  errors={linkErrors(`secondaryOneSide.${side}`)}
                  labelHint="Leave both fields blank to use the second link above."
                />
              </OneSideDisclosure>
            </Part>

            <Part id="home-new-in" title="New in">
              <Switch
                checked={newIn.shown}
                onChange={(shown) => set({ newIn: { ...newIn, shown } })}
                label="Show New in"
                description="Shown with the headline. Hidden if there are no products to show."
              />
              {newIn.shown ? (
                <>
                  <div className={styles.pair}>
                    <HomeWordField word="newIn" label="Heading" tools={sectionTools} />
                    <HomeWordField word="newInLink" label="Link text" hint="Opens all new arrivals. The number of items is added after it." tools={sectionTools} />
                  </div>
                  <CountField
                    name="newIn.count"
                    label="Number of products"
                    hint="Three products are shown beside the photograph; six are shown in a row below it instead."
                    value={newInCount}
                    counts={NEW_IN_COUNTS}
                    onChange={(count) => set({ newIn: { ...newIn, count } })}
                    error={errors['newIn.count']}
                  />
                  <Choices
                    legend="Products to show"
                    value={choosingNewIn ? 'picked' : 'newest'}
                    onChange={(from) => {
                      setChoosing({ at: doc.version, on: from === 'picked' })
                      if (from === 'newest') set({ newIn: { ...newIn, picks: [] } })
                    }}
                    options={[
                      { value: 'newest', label: 'Newest products', hint: 'Products marked New in, newest first.' },
                      { value: 'picked', label: 'Choose products', hint: 'Your products first, in order. The newest products fill any places left.' },
                    ]}
                  />
                  {choosingNewIn ? (
                    <ProductPicker
                      legend="Products"
                      hint={newInPicks.length > newInCount ? `Only the first ${newInCount} are shown.` : 'Unpublished products are left out.'}
                      value={newInPicks.map((slug) => productFor(known, slug))}
                      onChange={(list, order) => {
                        reorder('newIn.picks', order)
                        remember(list)
                        set({ newIn: { ...newIn, picks: list.map((p) => p.slug) } })
                      }}
                      max={6}
                      error={errors['newIn.picks']}
                      itemErrors={itemErrors(errors, 'newIn.picks')}
                    />
                  ) : null}
                </>
              ) : null}
            </Part>

            <Part id="home-sections" title="Sections" hint="Everything below the headline and New in, in the order customers see it. Open a section to edit it.">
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

            <Part id="home-search" title="Search engine listing">
              <p className={styles.note}>
                The home page’s title and description in search results and shared links are set in <EditorLink href="/admin/settings/store">Settings, Store details</EditorLink>.
              </p>
            </Part>
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={(path) => labelFor(path, sections)} />
        {readOnly ? null : <ToFinish id={`${uid}finish`} problems={toFinish} labelFor={(path) => labelFor(path, sections)} />}
      </OfficeForm>

      <DraftBar
        form={FORM}
        kept
        version={doc.version}
        edited={doc.edited}
        state={props.state}
        drafts
        hasDraft={props.hasDraft}
        previewHref={`/admin/preview/home/${side}`}
        toFinish={{ id: `${uid}finish`, count: Object.keys(toFinish).length }}
        pending={form.pending}
        intent={intent}
        discard={{ action: discardDocumentDraftAction, hidden: { key, version: String(doc.version) } }}
        schedule={{ at: props.scheduledAt, error: errors.publishAt, cancel: { action: unscheduleDocumentAction, hidden: { key, version: String(doc.version) } } }}
        readOnly={readOnly}
      />

      <div className={styles.history}>
        <VersionHistory
          versions={props.history}
          of={{ kind: 'document', ref: key }}
          viewHref="/admin/preview/home/men"
          outcome="The restored version is saved as a draft."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key, version: String(doc.version) },
                  onRestored: (result) => {
                    if (!result.value || !result.version) return
                    doc.replace(homeWithDefaults(result.value as HomeDocument), result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}
