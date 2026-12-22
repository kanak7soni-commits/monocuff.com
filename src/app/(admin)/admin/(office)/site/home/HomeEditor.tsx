'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import type { HomeDocument } from '@/lib/site/content'
import { checkCopy, META_MAX } from '@/lib/site/copy-checks'
import { homeFields } from '@/lib/site/copy-fields'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import { homeKey } from '@/lib/site/home'
import type { Side } from '@/lib/sides'
import type { HistoryRow } from '@/lib/site/versions'
import type { FabricChoice, StoryChoice } from '@/server/admin/site/home-editors'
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
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { toast } from '@/ui/Toast'
import { useShiftingErrors } from '../pages/editor-parts'
import { Between, ChalkChoice, EditorLink, HeadlinePreview, JournalPicks, markEdited, OneSideDisclosure, Part, SearchPreview } from './parts'
import styles from './editor.module.css'

const LABELS: Record<string, string> = {
  title: 'Title',
  description: 'Description for search engines',
  'hero.src': 'Photograph on tablets and computers',
  'hero.alt': 'Description of the photograph',
  'phoneHero.src': 'Photograph on phones',
  'phoneHero.alt': 'Description of the phone photograph',
  heroTitle: 'The line under the photograph',
  label: 'The neck label',
  'headline.text': 'Headline',
  'headline.chalk': 'The word with the running stitch',
  intro: 'Paragraph',
  'introOneSide.men': 'Paragraph while the shop sells men only',
  'primary.label': 'The button’s words',
  'primary.href': 'The button’s address',
  'secondary.label': 'The second link’s words',
  'secondary.href': 'The second link’s address',
  'categoryFeature.slug': 'The photograph beside Shop by category',
  fabric: 'The fabric story',
}

function labelFor(path: string): string {
  if (LABELS[path]) return LABELS[path]
  if (path.startsWith('look')) return 'The look'
  if (path.startsWith('journal')) return 'Stories in the journal band'
  if (path.startsWith('secondaryOneSide')) return 'The second link while the shop sells one side'
  return path
}

/** The product a list names, from what the page knows of it (a placeholder until the server sends it). */
function productFor(known: Record<string, PickedProduct>, slug: string): PickedProduct {
  return known[slug] ?? { slug, name: slug, fabricLine: '', price: 0 as PickedProduct['price'], side: 'unisex', image: null, inShop: false, hiddenWith: null }
}

/** The value as sent: the one-side words, and a neck label left empty (it then names the season), left out where nothing is written. */
function cleaned(value: HomeDocument): HomeDocument {
  const intro = value.introOneSide
  const link = value.secondaryOneSide
  const hasLink = (l?: { label: string; href: string }) => Boolean(l && (l.label.trim() || l.href.trim()))
  return {
    ...value,
    label: value.label?.trim() ? value.label : undefined,
    introOneSide: intro?.women?.trim() || intro?.men?.trim() ? intro : undefined,
    secondaryOneSide: hasLink(link?.women) || hasLink(link?.men) ? link : undefined,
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
  /** Every fabric, for the fabric story. */
  fabrics: readonly FabricChoice[]
  /** The season, which the neck label names while it is left empty. */
  season: string
  storeName: string
  bandsHasDraft: boolean
  history: readonly HistoryRow[]
  readOnly: string | null
  canUpload: boolean
}

/**
 * A side's home page (Site, Home pages, Women or Men): its parts in the order the page shows them,
 * the picture beside the headline and the look, the neck label, the headline with its
 * stitch-marked word, the paragraph and links (with their words while the shop sells this side
 * only), the photograph beside Shop by category, the fabric the fabric story tells, the journal
 * band's stories, and the words search engines show. Stitchford has no gifting season (STITCHFORD.md
 * §8), so there are no gifts to choose. Kept as a draft until published; Preview shows the real home
 * page with the draft.
 */
export function HomeEditor(props: HomeEditorProps) {
  const { side, facts, paths, stories, fabrics, readOnly, canUpload } = props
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
  const sideName = side === 'men' ? 'men' : 'women'
  const descriptionLength = withFacts(value.description, values).length
  const feature = value.categoryFeature.slug ? productFor(known, value.categoryFeature.slug) : null
  const linkErrors = (path: string) => ({ label: errors[`${path}.label`], href: errors[`${path}.href`] })

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    setIntent(submitter?.value === 'publish' ? 'publish' : 'draft')
    form.onSubmit(event)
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
            <legend className="visually-hidden">The home page</legend>

            <Part id={`${uid}hero`} title="The picture beside the headline" hint="In a 4 : 5 frame beside the headline on tablets and computers, and across the page in a wide crop on phones. The line under it, the model’s height and size and the photographer’s name follow.">
              <PhotoPicker
                legend="Photograph on tablets and computers"
                value={value.hero.src ? value.hero : null}
                onChange={(photo) => set({ hero: { src: photo?.src ?? '', width: photo?.width, height: photo?.height, alt: photo?.alt ?? '', position: photo?.src === value.hero.src ? value.hero.position : undefined } })}
                errors={{ src: errors['hero.src'], alt: errors['hero.alt'] }}
                canUpload={canUpload && !readOnly}
                name="hero"
              />
              <CropPicker
                legend="Where it is cropped"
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
                    Use the photograph above on phones too
                  </Button>
                </div>
              ) : null}
              <CropPicker
                legend="Where it is cropped on phones"
                photo={value.phoneHero.src ? value.phoneHero : null}
                value={value.phoneHero.position}
                onChange={(position) => set({ phoneHero: { ...value.phoneHero, position } })}
                frames={[{ label: 'Phones', aspect: 390 / 230 }]}
                error={errors['phoneHero.position']}
              />
              <WordsField
                id={`${uid}hero-title`}
                name="heroTitle"
                label="The line under the photograph"
                hint="In italic, in the house typeface (no amounts): what the photograph shows, for example The Oxford Shirt in sky."
                value={value.heroTitle}
                onChange={(heroTitle) => set({ heroTitle })}
                error={errors.heroTitle}
                max={100}
                serif
              />
              <ProductPicker
                legend="The look"
                hint="The shirts worn in the photograph, in order, up to four. The caption offers Shop the look, and the first shirt on sale gives the model’s height and size. Leave it empty for a photograph without shirts from the shop."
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

            <Part id={`${uid}headline`} title="The headline and paragraph" hint="Beside the picture on tablets and computers, under it on phones.">
              <WordsField
                id={`${uid}label`}
                name="label"
                label="The neck label"
                hint={`Above the headline, in small capitals: one short fact, for example Made in India. Left empty, it names the season from Settings, Store details: ${props.season}.`}
                value={value.label ?? ''}
                onChange={(label) => set({ label })}
                error={errors.label}
                max={30}
                optional
              />
              <WordsField id={`${uid}headline-text`} name="headline.text" label="Headline" hint="Set large in the house typeface, where amounts never go." value={value.headline.text} onChange={(text) => set({ headline: { ...value.headline, text } })} error={errors['headline.text']} max={60} serif />
              <ChalkChoice text={value.headline.text} value={value.headline.chalk} onChange={(chalk) => set({ headline: { ...value.headline, chalk } })} error={errors['headline.chalk']} disabled={Boolean(readOnly)} />
              <HeadlinePreview text={value.headline.text} chalk={value.headline.chalk} />
              <WordsField id={`${uid}intro`} name="intro" label="Paragraph" hint="Beside the headline, in the house typeface: no amounts." value={value.intro} onChange={(intro) => set({ intro })} error={errors.intro} multiline rows={4} max={600} serif />
              <OneSideDisclosure side={side} what="paragraph" written={Boolean(value.introOneSide?.[side])} problem={Boolean(errors[`introOneSide.${side}`])}>
                <WordsField
                  id={`${uid}intro-one`}
                  name={`introOneSide.${side}`}
                  label={`Paragraph while the shop sells ${sideName} only`}
                  hint="Used instead of the paragraph above while the other side of the shop is closed. Leave it empty to keep the paragraph."
                  value={value.introOneSide?.[side] ?? ''}
                  onChange={(text) => set({ introOneSide: { ...value.introOneSide, [side]: text } })}
                  error={errors[`introOneSide.${side}`]}
                  multiline
                  rows={4}
                  max={600}
                  serif
                  optional
                />
              </OneSideDisclosure>
              <LinkField legend="The button" value={value.primary} onChange={(primary) => set({ primary })} paths={paths} facts={facts} errors={linkErrors('primary')} labelHint="The page’s button, for example Shop Oxford shirts. Should its page leave the shop, it reads Shop new in." />
              <LinkField legend="The second link" value={value.secondary} onChange={(secondary) => set({ secondary })} paths={paths} facts={facts} errors={linkErrors('secondary')} labelHint="Beside the button, for example Find your size. Should its page leave the shop, the button stands alone." />
              <OneSideDisclosure side={side} what="second link" written={Boolean(value.secondaryOneSide?.[side])} problem={Boolean(errors[`secondaryOneSide.${side}.label`] || errors[`secondaryOneSide.${side}.href`])}>
                <LinkField
                  legend={`The second link while the shop sells ${sideName} only`}
                  value={value.secondaryOneSide?.[side] ?? { label: '', href: '' }}
                  onChange={(link) => set({ secondaryOneSide: { ...value.secondaryOneSide, [side]: link } })}
                  paths={paths}
                  facts={facts}
                  errors={linkErrors(`secondaryOneSide.${side}`)}
                  labelHint="Leave both empty to keep the second link above."
                />
              </OneSideDisclosure>
            </Part>

            <Between name="New in">shows the three newest shirts beside the headline, from the catalogue.</Between>

            <Part
              id={`${uid}categories`}
              title="Shop by category"
              hint={
                <>
                  The categories and their counts come from <EditorLink href="/admin/categories">Catalogue, Categories</EditorLink>. Beside them on tablets and computers, a product’s photograph with Shop the product.
                </>
              }
            >
              <ProductPicker
                legend="The photograph beside it"
                hint="One product: its main photograph. Should it leave the shop, the newest shirt of the first category takes its place. To change it, remove it and add another."
                value={feature ? [feature] : []}
                onChange={(list) => {
                  remember(list)
                  set({ categoryFeature: { slug: list[0]?.slug ?? '', position: list[0]?.slug === value.categoryFeature.slug ? value.categoryFeature.position : undefined } })
                }}
                max={1}
                error={errors['categoryFeature.slug'] ?? errors.categoryFeature}
              />
              {feature?.image ? (
                <CropPicker
                  legend="Where it is cropped"
                  photo={feature.image}
                  value={value.categoryFeature.position}
                  onChange={(position) => set({ categoryFeature: { ...value.categoryFeature, position } })}
                  frames={[
                    { label: 'Computers', aspect: 0.9 },
                    { label: 'Tablets', aspect: 0.6 },
                  ]}
                  error={errors['categoryFeature.position']}
                />
              ) : null}
            </Part>

            <Part
              id={`${uid}fabric`}
              title="The fabric story"
              hint={
                <>
                  One fabric, told by its swatch and its own words from <EditorLink href="/admin/fabrics">Catalogue, Fabrics</EditorLink>: where it is woven, its weight and what we make from it. Should no shirt be on sale in it, the first fabric that has one is told instead.
                </>
              }
            >
              <Field id={`${uid}fabric-slug`} label="The fabric" error={errors.fabric}>
                {(p) => (
                  <Select {...p} name="fabric" value={value.fabric ?? ''} onChange={(e) => set({ fabric: e.target.value || undefined })}>
                    <option value="">The first fabric with shirts on sale</option>
                    {fabrics.map((fabric) => (
                      <option key={fabric.slug} value={fabric.slug}>
                        {fabric.shirts ? `${fabric.name} (${fabric.shirts === 1 ? '1 shirt' : `${fabric.shirts} shirts`})` : `${fabric.name} (no shirts on sale)`}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </Part>

            <Between name="The making band">
              has its title and facts changed in <EditorLink href="/admin/site/home/bands">Our services</EditorLink>, with the band below it.
            </Between>

            <Between name="Our services">
              (delivery, returns and help with size) has its words changed in <EditorLink href="/admin/site/home/bands">Our services</EditorLink>
              {props.bandsHasDraft ? ' (a draft is waiting there)' : ''}. The amounts and days it states follow <EditorLink href="/admin/settings/policies">Settings, Policies</EditorLink>.
            </Between>

            <Part id={`${uid}journal`} title="From the journal" hint="A story leads the band, with up to three beside it.">
              <JournalPicks
                side={side}
                value={value.journal}
                onChange={(journal, order) => {
                  reorder('journal', order)
                  set({ journal })
                }}
                stories={stories}
                errors={errors}
                disabled={Boolean(readOnly)}
              />
            </Part>

            <Part id={`${uid}search`} title="In search results and link previews" hint="Not on the page itself: the browser tab’s title, and what search engines and shared links show.">
              <WordsField id={`${uid}title`} name="title" label="Title" hint={`In the browser tab and search results, before | ${props.storeName}.`} value={value.title ?? ''} onChange={(title) => set({ title })} error={errors.title} max={60} />
              <WordsField id={`${uid}description`} name="description" label="Description for search engines" hint="One or two plain sentences." value={value.description} onChange={(description) => set({ description })} error={errors.description} multiline rows={3} />
              <p className={descriptionLength > META_MAX ? styles.countOver : styles.count} aria-live="polite">
                <span className="num">{descriptionLength}</span> of <span className="num">{META_MAX}</span> characters with the facts filled in{descriptionLength > META_MAX ? `: ${descriptionLength - META_MAX} too many.` : '.'}
              </p>
              <SearchPreview title={`${withFacts(value.title ?? '', values)} | ${props.storeName}`} address={`/${side}`} description={withFacts(value.description, values)} />
            </Part>
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={labelFor} />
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
          outcome="It becomes the draft, to check and publish."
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

/** A list's problems by row ("look.2" → { "2": … }), for ProductPicker. */
function itemErrors(errors: Record<string, string>, prefix: string): Record<string, string> {
  return Object.fromEntries(Object.entries(errors).flatMap(([path, message]) => (new RegExp(`^${prefix}\\.(\\d+)$`).exec(path) ? [[path.split('.')[1]!, message]] : [])))
}
