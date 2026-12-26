'use client'

import { useId } from 'react'
import { sentenceName } from '@/lib/listing'
import { SERVICE_ROWS_MAX, type HomeDocument, type HomeItemsSection, type HomeMakingBand, type HomeServicesBand, type HomeWordsSection } from '@/lib/site/content'
import type { FactOption } from '@/lib/site/facts'
import { HOME_WORDS, JOURNAL_BAND_SIZE, type HomeWord } from '@/lib/site/home'
import type { Side } from '@/lib/sides'
import type { LinkChoice } from '@/lib/site/links'
import type { CategoryChoice, FabricChoice, StoryChoice } from '@/server/admin/site/home-editors'
import type { PickedProduct } from '@/server/admin/site/products'
import { WordsField } from '@/ui/admin/BlockEditor'
import { CropPicker } from '@/ui/admin/CropPicker'
import { LinkField } from '@/ui/admin/LinkField'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { ProductPicker } from '@/ui/admin/ProductPicker'
import { RepeatList } from '@/ui/admin/RepeatList'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { Switch } from '@/ui/Switch'
import { EditorLink, JournalPicks } from './parts'
import styles from './editor.module.css'

/*
 * The fields of each section of the home page, shown when its row is opened in the list of sections
 * (./SectionsList.tsx). A field's name is its path in the document, so a problem the server finds
 * moves focus to it.
 */

/** What every section's fields need of the editor around them. */
export interface SectionTools {
  value: HomeDocument
  set: (next: Partial<HomeDocument>) => void
  errors: Record<string, string>
  /** Keeps a list's problems beside their rows as they move. */
  reorder: (prefix: string, order: number[]) => void
  productFor: (slug: string) => PickedProduct
  remember: (products: readonly PickedProduct[]) => void
  linkChoices: readonly LinkChoice[]
  facts: readonly FactOption[]
  canUpload: boolean
  readOnly: boolean
}

/** A list's problems by row ("look.2" → { "2": … }), for ProductPicker. */
export function itemErrors(errors: Record<string, string>, prefix: string): Record<string, string> {
  return Object.fromEntries(Object.entries(errors).flatMap(([path, message]) => (path.startsWith(`${prefix}.`) && /^\d+$/.test(path.slice(prefix.length + 1)) ? [[path.slice(prefix.length + 1), message]] : [])))
}

const linkErrors = (errors: Record<string, string>, path: string) => ({ label: errors[`${path}.label`], href: errors[`${path}.href`] })

/* ───────────────────────── The shop's own sections ───────────────────────── */

const BESIDE_CATEGORIES = [
  { value: 'product', label: 'Product photograph' },
  { value: 'photo', label: 'Photograph from the library' },
  { value: 'none', label: 'No photograph', hint: 'The categories take the full width.' },
] as const

const CATEGORY_FRAMES = [
  { label: 'Computers', aspect: 0.9 },
  { label: 'Tablets', aspect: 0.6 },
]

export function CategoriesFields({ tools, categories }: { tools: SectionTools; categories: readonly CategoryChoice[] }) {
  const { value, set, errors, productFor, remember, linkChoices, facts, canUpload } = tools
  const { categoryFeature: feature, categoryList: list = { counts: true, leftOut: [] } } = value
  const change = (next: Partial<HomeDocument['categoryFeature']>) => set({ categoryFeature: { ...feature, ...next } })
  const product = feature.slug ? productFor(feature.slug) : null
  const { photo } = feature
  return (
    <>
      <p className={styles.partHint}>
        Lists the categories and hand-picked collections with published products, in the order set in <EditorLink href="/admin/categories">Catalogue, Categories</EditorLink>.
      </p>
      <HomeWordField word="categories" label="Heading" tools={tools} />
      <fieldset className={styles.choices} aria-describedby="category-list-hint">
        <legend className={styles.chalkLegend}>Categories to list</legend>
        <p id="category-list-hint" className={styles.note}>
          A category that is not ticked is left out of this section only, and stays in the shop.
        </p>
        {categories.map((category) => (
          <Checkbox
            key={category.slug}
            label={category.hidden ? `${category.name} (hidden in the shop)` : category.products ? category.name : `${category.name} (no published products)`}
            checked={!list.leftOut.includes(category.slug)}
            onChange={(e) => set({ categoryList: { ...list, leftOut: e.target.checked ? list.leftOut.filter((slug) => slug !== category.slug) : [...list.leftOut, category.slug] } })}
          />
        ))}
      </fieldset>
      <Switch checked={list.counts} onChange={(counts) => set({ categoryList: { ...list, counts } })} label="Show the number of items in each category" />
      <Choices legend="Beside the categories" hint="Shown on tablets and computers. Phones show the categories only." value={feature.show ?? 'product'} onChange={(show) => change({ show })} options={BESIDE_CATEGORIES} />
      {feature.show === 'photo' ? (
        <>
          <PhotoPicker
            legend="Photograph"
            value={photo ?? null}
            onChange={(next) => change({ photo: next ? { ...next, position: next.src === photo?.src ? photo.position : undefined } : undefined })}
            errors={{ src: errors['categoryFeature.photo.src'], alt: errors['categoryFeature.photo.alt'] }}
            canUpload={canUpload}
            name="categoryFeature.photo"
          />
          {photo ? <CropPicker legend="Crop position" photo={photo} value={photo.position} onChange={(position) => change({ photo: { ...photo, position } })} frames={CATEGORY_FRAMES} error={errors['categoryFeature.photo.position']} /> : null}
          <WordsField id="category-caption" name="categoryFeature.caption" label="Caption" hint="The photographer’s name is added after it." value={feature.caption ?? ''} onChange={(caption) => change({ caption })} error={errors['categoryFeature.caption']} max={120} optional />
          <LinkField legend="Link" optional name="categoryFeature.link" value={feature.link ?? NO_LINK} onChange={(link) => change({ link })} linkChoices={linkChoices} facts={facts} errors={linkErrors(errors, 'categoryFeature.link')} labelHint="Shown under the photograph. Hidden if the linked page is unpublished." />
        </>
      ) : feature.show === 'none' ? null : (
        <>
          <ProductPicker
            legend="Product"
            hint="Shows the main photograph of one product, with a link to it. If the product is unpublished, the newest product in the first category is shown. To show a different product, remove this one and add another."
            value={product ? [product] : []}
            onChange={(products) => {
              remember(products)
              change({ slug: products[0]?.slug ?? '', position: products[0]?.slug === feature.slug ? feature.position : undefined })
            }}
            max={1}
            error={errors['categoryFeature.slug'] ?? errors.categoryFeature}
          />
          {product?.image ? <CropPicker legend="Crop position" photo={product.image} value={feature.position} onChange={(position) => change({ position })} frames={CATEGORY_FRAMES} error={errors['categoryFeature.position']} /> : null}
        </>
      )}
    </>
  )
}

export function FabricFields({ tools, fabrics }: { tools: SectionTools; fabrics: readonly FabricChoice[] }) {
  const id = useId()
  const { value, set, errors } = tools
  const withProducts = fabrics.filter((f) => f.shirts > 0 && !f.hidden)
  const fabric = withProducts.find((f) => f.slug === value.fabric) ?? withProducts[0]
  return (
    <>
      <p className={styles.partHint}>
        Shows one fabric’s swatch, origin, weight and products, from <EditorLink href="/admin/fabrics">Catalogue, Fabrics</EditorLink>. If it is hidden or has no published products, the first fabric that has some is shown.
        {fabrics.length && fabrics.every((f) => f.hidden) ? ' All fabrics are hidden from the shop, so this section is hidden too.' : null}
      </p>
      <HomeWordField word="fabric" label="Label above the fabric’s name" tools={tools} />
      <Field id={id} label="Fabric" error={errors.fabric}>
        {(p) => (
          <Select {...p} name="fabric" value={value.fabric ?? ''} onChange={(e) => set({ fabric: e.target.value || undefined })}>
            <option value="">First fabric with published products</option>
            {fabrics.map((fabric) => (
              <option key={fabric.slug} value={fabric.slug}>
                {fabric.hidden ? `${fabric.name} (hidden)` : fabric.shirts ? `${fabric.name} (${fabric.shirts === 1 ? '1 product' : `${fabric.shirts} products`})` : `${fabric.name} (no published products)`}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className={styles.pair}>
        <HomeWordField word="fabricLink" label="Link to the fabric’s products" hint="The number of products is added after it." standard={fabric ? `Shop ${sentenceName(fabric)}` : undefined} tools={tools} />
        <HomeWordField word="fabricsLink" label="Link to all fabrics" hint="The number of fabrics is added after it." tools={tools} />
      </div>
    </>
  )
}

const BESIDE_POINTS = [
  { value: 'drawing', label: 'Drawing of a shirt pattern' },
  { value: 'photo', label: 'Photograph from the library' },
  { value: 'none', label: 'Nothing', hint: 'The points take the full width.' },
] as const

type Point = HomeMakingBand['facts'][number]

export function MakingFields({ making, tools }: { making: HomeMakingBand; tools: SectionTools }) {
  const id = useId()
  const { set, errors, reorder, readOnly, canUpload } = tools
  const change = (next: Partial<HomeMakingBand>) => set({ making: { ...making, ...next } })
  const { photo } = making
  return (
    <>
      <p className={styles.partHint}>A title and up to three points on dark green. Each point must be true of every product.</p>
      <WordsField id={`${id}title`} name="making.title" label="Title" value={making.title} onChange={(title) => change({ title })} error={errors['making.title']} max={60} />
      <RepeatList<Point>
        legend="Points"
        items={making.facts}
        onChange={(facts, order) => {
          reorder('making.facts', order)
          change({ facts })
        }}
        itemLabel={(point, index) => point.title || `Point ${index + 1}`}
        newItem={readOnly ? undefined : () => ({ title: '', text: '' })}
        addLabel="Add point"
        min={1}
        max={3}
        grouped
        error={errors['making.facts']}
        render={(point, index, update) => (
          <div className={styles.pair}>
            <WordsField id={`${id}${index}title`} name={`making.facts.${index}.title`} label="Heading" value={point.title} onChange={(title) => update({ ...point, title })} error={errors[`making.facts.${index}.title`]} max={40} />
            <WordsField id={`${id}${index}text`} name={`making.facts.${index}.text`} label="Text" value={point.text} onChange={(text) => update({ ...point, text })} error={errors[`making.facts.${index}.text`]} multiline rows={2} max={200} />
          </div>
        )}
      />
      <Choices legend="Beside the points" hint="Shown below the points on phones and tablets." value={making.beside ?? 'drawing'} onChange={(beside) => change({ beside })} options={BESIDE_POINTS} />
      {making.beside === 'photo' ? (
        <>
          <PhotoPicker
            legend="Photograph"
            value={photo ?? null}
            onChange={(next) => change({ photo: next ? { ...next, position: next.src === photo?.src ? photo.position : undefined } : undefined })}
            errors={{ src: errors['making.photo.src'], alt: errors['making.photo.alt'] }}
            canUpload={canUpload}
            name="making.photo"
          />
          {photo ? (
            <CropPicker
              legend="Crop position"
              photo={photo}
              value={photo.position}
              onChange={(position) => change({ photo: { ...photo, position } })}
              frames={[
                { label: 'Computers', aspect: 7 / 6 },
                { label: 'Tablets and phones', aspect: 3 / 2 },
              ]}
              error={errors['making.photo.position']}
            />
          ) : null}
        </>
      ) : null}
    </>
  )
}

type ServiceRow = HomeServicesBand['rows'][number]

export function ServicesFields({ services, tools }: { services: HomeServicesBand; tools: SectionTools }) {
  const id = useId()
  const { set, errors, reorder, readOnly, linkChoices, facts } = tools
  const change = (next: Partial<HomeServicesBand>) => set({ services: { ...services, ...next } })
  const { assistance } = services
  const setAssistance = (next: Partial<HomeServicesBand['assistance']>) => change({ assistance: { ...assistance, ...next } })
  return (
    <>
      <p className={styles.partHint}>
        Up to four services and size assistance. Insert amounts and days from <EditorLink href="/admin/settings/policies">Settings</EditorLink>, so that they stay up to date.
      </p>
      <WordsField id={`${id}title`} name="services.title" label="Title" value={services.title} onChange={(title) => change({ title })} error={errors['services.title']} max={40} />
      <RepeatList<ServiceRow>
        legend="Services"
        items={services.rows}
        onChange={(rows, order) => {
          reorder('services.rows', order)
          change({ rows })
        }}
        itemLabel={(row, index) => row.name || `Service ${index + 1}`}
        newItem={readOnly ? undefined : () => ({ name: '', text: '' })}
        addLabel="Add service"
        max={SERVICE_ROWS_MAX}
        grouped
        error={errors['services.rows']}
        render={(row, index, update) => (
          <>
            <div className={styles.pair}>
              <WordsField id={`${id}${index}name`} name={`services.rows.${index}.name`} label="Heading" value={row.name} onChange={(name) => update({ ...row, name })} error={errors[`services.rows.${index}.name`]} max={40} />
              <WordsField id={`${id}${index}text`} name={`services.rows.${index}.text`} label="Text" value={row.text} onChange={(text) => update({ ...row, text })} error={errors[`services.rows.${index}.text`]} multiline rows={2} max={160} />
            </div>
            <LinkField
              legend="Link"
              optional
              name={`services.rows.${index}`}
              value={{ label: '', href: row.href ?? '' }}
              onChange={({ href }) => update({ ...row, href })}
              linkChoices={linkChoices}
              facts={facts}
              errors={{ href: errors[`services.rows.${index}.href`] }}
              addressOnly
            />
          </>
        )}
      />
      <Switch checked={assistance.shown} onChange={(shown) => setAssistance({ shown })} label="Show size assistance" description="Shown last, with a link to a WhatsApp chat." />
      {assistance.shown ? (
        <>
          <HomeWordField word="assistance" label="Size assistance heading" tools={tools} />
          <WordsField id={`${id}sentence`} name="services.assistance.text" label="Size assistance text" value={assistance.text} onChange={(text) => setAssistance({ text })} error={errors['services.assistance.text']} multiline rows={3} max={240} optional />
          <WordsField id={`${id}whatsapp`} name="services.assistance.whatsappLink" label="WhatsApp link text" hint="Opens a chat with the number in Settings, Contact and legal. Leave blank for no link." value={assistance.whatsappLink} onChange={(whatsappLink) => setAssistance({ whatsappLink })} error={errors['services.assistance.whatsappLink']} max={48} optional />
        </>
      ) : null}
    </>
  )
}

const STORY_COUNTS = [1, 2, 3, 4] as const

export function JournalFields({ side, stories, tools }: { side: Side; stories: readonly StoryChoice[]; tools: SectionTools }) {
  const { value, set, errors, reorder, readOnly } = tools
  const count = value.journalCount ?? JOURNAL_BAND_SIZE
  return (
    <>
      <p className={styles.partHint}>One main story, with up to three beside it. The section is hidden while no stories are published, or while the journal is hidden from the shop.</p>
      <div className={styles.pair}>
        <HomeWordField word="journal" label="Heading" tools={tools} />
        <HomeWordField word="journalLink" label="Link text" hint="Opens the journal page." tools={tools} />
      </div>
      <CountField name="journalCount" label="Number of stories" value={count} counts={STORY_COUNTS} onChange={(journalCount) => set({ journalCount })} error={errors.journalCount} />
      <JournalPicks
        side={side}
        value={value.journal}
        count={count}
        onChange={(journal, order) => {
          reorder('journal', order)
          set({ journal })
        }}
        stories={stories}
        errors={errors}
        disabled={readOnly}
      />
    </>
  )
}

/* ───────────────────────── Sections staff add ───────────────────────── */

const NO_LINK = { label: '', href: '' }

export function WordsFields({ section, at, update, tools }: { section: HomeWordsSection; at: string; update: (next: HomeWordsSection) => void; tools: SectionTools }) {
  const id = useId()
  const { errors, linkChoices, facts, canUpload } = tools
  const set = (next: Partial<HomeWordsSection>) => update({ ...section, ...next })
  const { photo } = section
  return (
    <>
      <WordsField id={`${id}heading`} name={`${at}.heading`} label="Heading" value={section.heading} onChange={(heading) => set({ heading })} error={errors[`${at}.heading`]} max={60} />
      <WordsField id={`${id}text`} name={`${at}.text`} label="Paragraph" value={section.text ?? ''} onChange={(text) => set({ text })} error={errors[`${at}.text`]} multiline rows={4} max={400} optional />
      <LinkField legend="First link" optional name={`${at}.primary`} value={section.primary ?? NO_LINK} onChange={(primary) => set({ primary })} linkChoices={linkChoices} facts={facts} errors={linkErrors(errors, `${at}.primary`)} labelHint="For example Shop linen shirts. Hidden if the linked page is unpublished." />
      <Checkbox label="Show the first link as a button" checked={section.button} onChange={(e) => set({ button: e.target.checked })} />
      <LinkField legend="Second link" optional name={`${at}.secondary`} value={section.secondary ?? NO_LINK} onChange={(secondary) => set({ secondary })} linkChoices={linkChoices} facts={facts} errors={linkErrors(errors, `${at}.secondary`)} />
      <PhotoPicker
        legend="Photograph (optional)"
        value={photo ?? null}
        onChange={(next) => set({ photo: next ? { ...next, position: next.src === photo?.src ? photo.position : undefined } : undefined })}
        errors={{ src: errors[`${at}.photo.src`], alt: errors[`${at}.photo.alt`] }}
        canUpload={canUpload}
        optional
        name={`${at}.photo`}
      />
      {photo ? (
        <>
          <Choices
            legend="Photograph position"
            hint="On phones, the photograph is always above the text."
            value={section.place}
            onChange={(place) => set({ place })}
            options={[
              { value: 'left', label: 'Left of the text' },
              { value: 'right', label: 'Right of the text' },
              { value: 'above', label: 'Above the text, full width' },
            ]}
          />
          <CropPicker
            legend="Crop position"
            photo={photo}
            value={photo.position}
            onChange={(position) => set({ photo: { ...photo, position } })}
            frames={
              section.place === 'above'
                ? [
                    { label: 'Tablets and computers', aspect: 5 / 2 },
                    { label: 'Phones', aspect: 3 / 2 },
                  ]
                : [
                    { label: 'Tablets and computers', aspect: 3 / 2 },
                    { label: 'Phones', aspect: 4 / 5 },
                  ]
            }
            error={errors[`${at}.photo.position`]}
          />
        </>
      ) : null}
      <Choices
        legend="Background"
        value={section.ground}
        onChange={(ground) => set({ ground })}
        options={[
          { value: 'page', label: 'Page background' },
          { value: 'dark', label: 'Dark background, across the full page' },
        ]}
      />
    </>
  )
}

const COUNTS = [3, 4, 6] as const

export function ItemsFields({ section, at, update, tools, categories }: { section: HomeItemsSection; at: string; update: (next: HomeItemsSection) => void; tools: SectionTools; categories: readonly CategoryChoice[] }) {
  const id = useId()
  const { errors, linkChoices, facts, reorder, productFor, remember } = tools
  const set = (next: Partial<HomeItemsSection>) => update({ ...section, ...next })
  return (
    <>
      <WordsField id={`${id}heading`} name={`${at}.heading`} label="Heading" value={section.heading} onChange={(heading) => set({ heading })} error={errors[`${at}.heading`]} max={60} />
      <WordsField id={`${id}text`} name={`${at}.text`} label="Text" hint="Shown under the heading. Up to 200 characters." value={section.text ?? ''} onChange={(text) => set({ text })} error={errors[`${at}.text`]} max={200} optional />
      <LinkField legend="Link" optional name={`${at}.link`} value={section.link ?? NO_LINK} onChange={(link) => set({ link })} linkChoices={linkChoices} facts={facts} errors={linkErrors(errors, `${at}.link`)} labelHint="Shown beside the heading, for example Shop all linen shirts. Hidden if the linked page is unpublished." />
      <Choices
        legend="Products to show"
        value={section.from}
        onChange={(from) => set({ from })}
        options={[
          { value: 'picked', label: 'Choose products', hint: 'Three to six products, in order. Unpublished products are left out.' },
          { value: 'category', label: 'Newest products in a category', hint: 'Updates as products are published. A hand-picked collection keeps its own order.' },
        ]}
      />
      {section.from === 'picked' ? (
        <ProductPicker
          legend="Products"
          hint="Phones do not show the last of three or five products, and tablets do not show the last of five."
          value={section.products.map(productFor)}
          onChange={(list, order) => {
            reorder(`${at}.products`, order)
            remember(list)
            set({ products: list.map((p) => p.slug) })
          }}
          max={6}
          error={errors[`${at}.products`]}
          itemErrors={itemErrors(errors, `${at}.products`)}
        />
      ) : (
        <div className={styles.pair}>
          <Field id={`${id}category`} label="Category" error={errors[`${at}.category`]}>
            {(p) => (
              <Select {...p} name={`${at}.category`} value={section.category ?? ''} onChange={(e) => set({ category: e.target.value || undefined })}>
                <option value="">Choose category</option>
                {section.category && !categories.some((c) => c.slug === section.category) ? <option value={section.category}>{section.category} (removed)</option> : null}
                {categories.map((category) => (
                  <option key={category.slug} value={category.slug}>
                    {category.hidden ? `${category.name} (hidden)` : category.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <CountField name={`${at}.count`} label="Number of products" value={section.count} counts={COUNTS} onChange={(count) => set({ count })} error={errors[`${at}.count`]} />
        </div>
      )}
    </>
  )
}

/* ───────────────────────── Pieces ───────────────────────── */

/** One of a few choices, as radio buttons (arrow keys move between them). */
export function Choices<T extends string>({ legend, hint, value, onChange, options }: { legend: string; hint?: string; value: T; onChange: (next: T) => void; options: readonly { value: T; label: string; hint?: string }[] }) {
  const id = useId()
  return (
    <fieldset className={styles.choices} aria-describedby={hint ? `${id}hint` : undefined}>
      <legend className={styles.chalkLegend}>{legend}</legend>
      {hint ? (
        <p id={`${id}hint`} className={styles.note}>
          {hint}
        </p>
      ) : null}
      {options.map((option) => (
        <label key={option.value} className={styles.choice}>
          <input type="radio" name={id} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
          <span className={styles.choiceText}>
            <span>{option.label}</span>
            {option.hint ? <span className={styles.choiceHint}>{option.hint}</span> : null}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

/** How many of something to show, as a list of the numbers that fill the section's rows. */
export function CountField<N extends number>({ name, label, hint, value, counts, onChange, error }: { name: string; label: string; hint?: string; value: number; counts: readonly [N, ...N[]]; onChange: (next: N) => void; error?: string }) {
  const id = useId()
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      {(p) => (
        <Select {...p} name={name} value={String(value)} onChange={(e) => onChange(counts.find((count) => String(count) === e.target.value) ?? counts[0])}>
          {counts.map((count) => (
            <option key={count} value={count}>
              {count}
            </option>
          ))}
        </Select>
      )}
    </Field>
  )
}

/** One of the page's own headings or links: empty, it shows (as the placeholder) the words the shop uses. */
export function HomeWordField({ word, label, hint, standard = HOME_WORDS[word], tools }: { word: HomeWord; label: string; hint?: string; standard?: string; tools: SectionTools }) {
  const id = useId()
  const { value, set, errors } = tools
  return (
    <WordsField
      id={id}
      name={`words.${word}`}
      label={label}
      hint={hint}
      placeholder={standard}
      value={value.words?.[word] ?? ''}
      onChange={(text) => set({ words: { ...value.words, [word]: text } })}
      error={errors[`words.${word}`]}
      max={40}
      optional
    />
  )
}
