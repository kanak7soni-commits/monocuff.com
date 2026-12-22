'use client'

import { useId } from 'react'
import type { HomeDocument, HomeItemsSection, HomeMakingBand, HomeServicesBand, HomeWordsSection } from '@/lib/site/content'
import type { FactOption } from '@/lib/site/facts'
import type { Side } from '@/lib/sides'
import type { CategoryChoice, FabricChoice, StoryChoice } from '@/server/admin/site/home-editors'
import type { PickedProduct } from '@/server/admin/site/products'
import { WordsField } from '@/ui/admin/BlockEditor'
import { CropPicker } from '@/ui/admin/CropPicker'
import { LinkField } from '@/ui/admin/LinkField'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { ProductPicker } from '@/ui/admin/ProductPicker'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Select } from '@/ui/Select'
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
  paths: readonly string[]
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

export function CategoriesFields({ tools }: { tools: SectionTools }) {
  const { value, set, errors, productFor, remember } = tools
  const { categoryFeature } = value
  const feature = categoryFeature.slug ? productFor(categoryFeature.slug) : null
  return (
    <>
      <p className={styles.partHint}>
        Lists every category with published products, from <EditorLink href="/admin/categories">Catalogue, Categories</EditorLink>. On tablets and computers, a product photograph is shown beside them.
      </p>
      <ProductPicker
        legend="Product photograph"
        hint="Shows the main photograph of one product. If the product is unpublished, the newest product in the first category is shown. To change it, remove it and add another."
        value={feature ? [feature] : []}
        onChange={(list) => {
          remember(list)
          set({ categoryFeature: { slug: list[0]?.slug ?? '', position: list[0]?.slug === categoryFeature.slug ? categoryFeature.position : undefined } })
        }}
        max={1}
        error={errors['categoryFeature.slug'] ?? errors.categoryFeature}
      />
      {feature?.image ? (
        <CropPicker
          legend="Crop position"
          photo={feature.image}
          value={categoryFeature.position}
          onChange={(position) => set({ categoryFeature: { ...categoryFeature, position } })}
          frames={[
            { label: 'Computers', aspect: 0.9 },
            { label: 'Tablets', aspect: 0.6 },
          ]}
          error={errors['categoryFeature.position']}
        />
      ) : null}
    </>
  )
}

export function FabricFields({ tools, fabrics }: { tools: SectionTools; fabrics: readonly FabricChoice[] }) {
  const id = useId()
  const { value, set, errors } = tools
  return (
    <>
      <p className={styles.partHint}>
        Shows one fabric’s swatch, origin, weight and products, from <EditorLink href="/admin/fabrics">Catalogue, Fabrics</EditorLink>. If it has no published products, the first fabric that has some is shown.
      </p>
      <Field id={id} label="Fabric" error={errors.fabric}>
        {(p) => (
          <Select {...p} name="fabric" value={value.fabric ?? ''} onChange={(e) => set({ fabric: e.target.value || undefined })}>
            <option value="">First fabric with published products</option>
            {fabrics.map((fabric) => (
              <option key={fabric.slug} value={fabric.slug}>
                {fabric.shirts ? `${fabric.name} (${fabric.shirts === 1 ? '1 product' : `${fabric.shirts} products`})` : `${fabric.name} (no published products)`}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </>
  )
}

export function MakingFields({ making, tools }: { making: HomeMakingBand; tools: SectionTools }) {
  const id = useId()
  const { set, errors, reorder, readOnly } = tools
  const change = (next: Partial<HomeMakingBand>) => set({ making: { ...making, ...next } })
  const setFact = (index: number, next: Partial<HomeMakingBand['facts'][number]>) => change({ facts: making.facts.map((fact, i) => (i === index ? { ...fact, ...next } : fact)) })
  return (
    <>
      <p className={styles.partHint}>A title and up to three points on dark green, shown beside a drawing of a shirt pattern. Each point must be true of every product.</p>
      <WordsField id={`${id}title`} name="making.title" label="Title" value={making.title} onChange={(title) => change({ title })} error={errors['making.title']} max={60} />
      {making.facts.map((fact, index) => (
        <fieldset key={index} className={styles.sentence}>
          <legend className={styles.chalkLegend}>Point {index + 1}</legend>
          <div className={styles.pair}>
            <WordsField id={`${id}${index}title`} name={`making.facts.${index}.title`} label="Heading" value={fact.title} onChange={(title) => setFact(index, { title })} error={errors[`making.facts.${index}.title`]} max={40} />
            <WordsField id={`${id}${index}text`} name={`making.facts.${index}.text`} label="Text" value={fact.text} onChange={(text) => setFact(index, { text })} error={errors[`making.facts.${index}.text`]} multiline rows={2} max={200} />
          </div>
          {making.facts.length > 1 && !readOnly ? (
            <div>
              <Button
                type="button"
                variant="text"
                onClick={() => {
                  reorder(
                    'making.facts',
                    making.facts.map((_, i) => i).filter((i) => i !== index),
                  )
                  change({ facts: making.facts.filter((_, i) => i !== index) })
                }}
              >
                Remove point {index + 1}
              </Button>
            </div>
          ) : null}
        </fieldset>
      ))}
      {making.facts.length < 3 && !readOnly ? (
        <div>
          <Button type="button" variant="secondary" onClick={() => change({ facts: [...making.facts, { title: '', text: '' }] })}>
            Add point
          </Button>
        </div>
      ) : null}
      <ListProblem message={errors['making.facts']} />
    </>
  )
}

export function ServicesFields({ services, tools }: { services: HomeServicesBand; tools: SectionTools }) {
  const id = useId()
  const { set, errors } = tools
  const change = (next: Partial<HomeServicesBand>) => set({ services: { ...services, ...next } })
  const rows = [
    { key: 'delivery', legend: 'Delivery', links: 'Links to /help/delivery.', row: services.delivery },
    { key: 'returns', legend: 'Returns', links: 'Links to /help/returns.', row: services.returns ?? { name: '', text: '' } },
  ] as const
  return (
    <>
      <p className={styles.partHint}>
        Delivery, returns and size assistance. Insert amounts and days as facts so that they follow <EditorLink href="/admin/settings/policies">Settings, Policies</EditorLink>; {'{{deliveryCharges}}'} states the full delivery charge.
      </p>
      <WordsField id={`${id}title`} name="services.title" label="Title" value={services.title} onChange={(title) => change({ title })} error={errors['services.title']} max={40} />
      {rows.map(({ key, legend, links, row }) => (
        <fieldset key={key} className={styles.sentence}>
          <legend className={styles.chalkLegend}>{legend}</legend>
          <div className={styles.pair}>
            <WordsField id={`${id}${key}name`} name={`services.${key}.name`} label="Heading" hint={links} value={row.name} onChange={(name) => change({ [key]: { ...row, name } })} error={errors[`services.${key}.name`]} max={40} />
            <WordsField id={`${id}${key}text`} name={`services.${key}.text`} label="Text" hint="Shown under the heading." value={row.text} onChange={(text) => change({ [key]: { ...row, text } })} error={errors[`services.${key}.text`]} multiline rows={2} max={160} />
          </div>
        </fieldset>
      ))}
      <WordsField id={`${id}sentence`} name="services.sentence" label="Size assistance" hint="Shown in the third column." value={services.sentence} onChange={(sentence) => change({ sentence })} error={errors['services.sentence']} multiline rows={3} max={240} />
      <WordsField id={`${id}whatsapp`} name="services.whatsappLink" label="WhatsApp link text" hint="Opens a chat with the number in Settings, Contact and legal." value={services.whatsappLink} onChange={(whatsappLink) => change({ whatsappLink })} error={errors['services.whatsappLink']} max={48} />
    </>
  )
}

export function JournalFields({ side, stories, tools }: { side: Side; stories: readonly StoryChoice[]; tools: SectionTools }) {
  const { value, set, errors, reorder, readOnly } = tools
  return (
    <>
      <p className={styles.partHint}>One main story, with up to three beside it. The section is hidden while no stories are published.</p>
      <JournalPicks
        side={side}
        value={value.journal}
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
  const { errors, paths, facts, canUpload } = tools
  const set = (next: Partial<HomeWordsSection>) => update({ ...section, ...next })
  const { photo } = section
  return (
    <>
      <WordsField id={`${id}heading`} name={`${at}.heading`} label="Heading" value={section.heading} onChange={(heading) => set({ heading })} error={errors[`${at}.heading`]} max={60} />
      <WordsField id={`${id}text`} name={`${at}.text`} label="Paragraph" value={section.text ?? ''} onChange={(text) => set({ text })} error={errors[`${at}.text`]} multiline rows={4} max={400} optional />
      <LinkField legend="First link (optional)" name={`${at}.primary`} value={section.primary ?? NO_LINK} onChange={(primary) => set({ primary })} paths={paths} facts={facts} errors={linkErrors(errors, `${at}.primary`)} labelHint="For example Shop linen shirts. Hidden if the linked page is unpublished." />
      <Checkbox label="Show the first link as a button" checked={section.button} onChange={(e) => set({ button: e.target.checked })} />
      <LinkField legend="Second link (optional)" name={`${at}.secondary`} value={section.secondary ?? NO_LINK} onChange={(secondary) => set({ secondary })} paths={paths} facts={facts} errors={linkErrors(errors, `${at}.secondary`)} />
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
            hint="On phones, the photograph is always above the words."
            value={section.place}
            onChange={(place) => set({ place })}
            options={[
              { value: 'left', label: 'Left of the words' },
              { value: 'right', label: 'Right of the words' },
              { value: 'above', label: 'Above the words, full width' },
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
          { value: 'dark', label: 'Dark green, across the full page' },
        ]}
      />
    </>
  )
}

const COUNTS = [3, 4, 6] as const

export function ItemsFields({ section, at, update, tools, categories }: { section: HomeItemsSection; at: string; update: (next: HomeItemsSection) => void; tools: SectionTools; categories: readonly CategoryChoice[] }) {
  const id = useId()
  const { errors, paths, facts, reorder, productFor, remember } = tools
  const set = (next: Partial<HomeItemsSection>) => update({ ...section, ...next })
  return (
    <>
      <WordsField id={`${id}heading`} name={`${at}.heading`} label="Heading" value={section.heading} onChange={(heading) => set({ heading })} error={errors[`${at}.heading`]} max={60} />
      <WordsField id={`${id}text`} name={`${at}.text`} label="Text" hint="One line under the heading." value={section.text ?? ''} onChange={(text) => set({ text })} error={errors[`${at}.text`]} max={200} optional />
      <LinkField legend="Link (optional)" name={`${at}.link`} value={section.link ?? NO_LINK} onChange={(link) => set({ link })} paths={paths} facts={facts} errors={linkErrors(errors, `${at}.link`)} labelHint="Shown beside the heading, for example Shop all linen shirts. Hidden if the linked page is unpublished." />
      <Choices
        legend="Products to show"
        value={section.from}
        onChange={(from) => set({ from })}
        options={[
          { value: 'picked', label: 'Choose products', hint: 'Three to six products, in order. Unpublished products are left out.' },
          { value: 'category', label: 'Newest products in a category', hint: 'Updates as products are published.' },
        ]}
      />
      {section.from === 'picked' ? (
        <ProductPicker
          legend="Products"
          hint="Phones show an even number, so the last of three or five products is left out there."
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
          <Field id={`${id}count`} label="Number of products" error={errors[`${at}.count`]}>
            {(p) => (
              <Select {...p} name={`${at}.count`} value={String(section.count)} onChange={(e) => set({ count: COUNTS.find((count) => String(count) === e.target.value) ?? 3 })}>
                {COUNTS.map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      )}
    </>
  )
}

/* ───────────────────────── Pieces ───────────────────────── */

/** One of a few choices, as radio buttons (arrow keys move between them). */
function Choices<T extends string>({ legend, hint, value, onChange, options }: { legend: string; hint?: string; value: T; onChange: (next: T) => void; options: readonly { value: T; label: string; hint?: string }[] }) {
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

/** A problem with a list as a whole ("Add at least one point."). */
function ListProblem({ message }: { message: string | undefined }) {
  if (!message) return null
  return (
    <p role="alert" className={styles.problem}>
      <Icon name="alert" size={16} /> {message}
    </p>
  )
}
