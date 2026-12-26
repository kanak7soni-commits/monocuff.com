'use client'

import { PRODUCTS_COUNTS, PRODUCTS_MAX, type Block, type FaqItem, type Figure, type ListItem, type OfferedKey, type ProductsCount, type TableRow } from '@/content/types'
import { addColumn, anchorFor, anchorsIn, asListItem, asTableRow, IMAGE_LAYOUTS, moveColumn, offeredLine, removeColumn, SIZE_CHART_LABELS, storedListItem, storedTableRow } from '@/lib/site/block-editing'
import { choiceName, isOffered } from '@/lib/site/links'
import { plainText } from '@/content/text'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { LinkField } from '@/ui/admin/LinkField'
import { CropPicker, type CropFrame } from '@/ui/admin/CropPicker'
import { PhotoPicker, type PickedPhoto } from '@/ui/admin/PhotoPicker'
import { ProductPicker, type PickedProduct } from '@/ui/admin/ProductPicker'
import { productNamed } from '@/ui/admin/ProductPicker/named'
import { RepeatList } from '@/ui/admin/RepeatList'
import { SideOptions, useTools, WordsField, type WordingOption } from './parts'
import styles from './BlockEditor.module.css'

export interface SectionFormProps {
  block: Block
  index: number
  blocks: readonly Block[]
  /** Replaces the section. */
  update: (next: Block) => void
  /** The problems under this section, by the rest of their path ("text", "items.2", "src"). */
  errors: Readonly<Record<string, string>>
  /** Stem for the section's ids (stable while it moves). */
  id: string
  /** Its heading address follows its words (a heading added in this visit, its address not typed). */
  anchorFollows: boolean
  onAnchorTyped: () => void
}

/** Under a point, a table's row or a question that follows a choice in Settings: when it shows. */
function OfferedNote({ offered }: { offered: OfferedKey | undefined }) {
  const line = offeredLine(offered)
  return line ? <p className={styles.hint}>{line}.</p> : null
}

const pointLabel = (item: ListItem, index: number) => plainText(item.text).slice(0, 40) || `Point ${index + 1}`

/**
 * The form for one section, by its kind: its words with Add link and the facts menu, a table's
 * columns and rows, photographs through PhotoPicker with their place on the page, a product through
 * ProductPicker, the size chart; then "Visibility". Every field is named by its
 * path, so a problem the server returns sits beside it and receives focus.
 */
export function SectionForm({ block, index, blocks, update, errors, id, anchorFollows, onAnchorTyped }: SectionFormProps) {
  const tools = useTools()
  const path = `${tools.name}.${index}`
  const story = tools.variant === 'story'
  const err = (rest: string) => errors[rest]
  // A product no longer in the catalogue keeps its place under its address, to be taken out.
  const productFor = (slug: string): PickedProduct => productNamed(slug, tools.products)
  const collections = tools.linkChoices.flatMap((choice) => (choice.group === 'Collections' && isOffered(choice) ? [{ slug: choice.href.split('/').at(-1)!, name: choiceName(choice) }] : []))
  const when = (
    <SideOptions
      id={`${id}-side`}
      what="this section"
      when={block.shownWhen}
      onWhen={(shownWhen) => update({ ...block, shownWhen } as Block)}
      whenError={err('shownWhen')}
      wordings={wordingsFor(block, path, errors, (next) => update(next))}
    />
  )

  switch (block.type) {
    case 'p':
    case 'note':
      return (
        <>
          <WordsField
            id={`${id}-text`}
            name={`${path}.text`}
            label={block.type === 'p' ? 'Text' : 'Note'}
            hint={block.type === 'note' ? 'A short notice, set apart from the text around it.' : undefined}
            value={block.text}
            onChange={(text) => update({ ...block, text })}
            error={err('text')}
            multiline
            rows={block.type === 'p' ? 6 : 3}
            max={block.type === 'p' ? 1500 : 400}
            links
          />
          {when}
        </>
      )

    case 'h2':
    case 'h3': {
      const taken = anchorsIn(blocks, index)
      const shopPath = `#${block.id || anchorFor(block.text, taken)}`
      return (
        <>
          <WordsField
            id={`${id}-text`}
            name={`${path}.text`}
            label="Heading"
            hint={block.type === 'h2' ? 'Listed under On this page when the page has at least three headings.' : undefined}
            value={block.text}
            onChange={(text) => update({ ...block, text, ...(anchorFollows ? { id: text.trim() ? anchorFor(text, taken) : '' } : {}) } as Block)}
            error={err('text')}
            max={80}
          />
          <Field
            id={`${id}-anchor`}
            label="Heading link"
            optional={block.type === 'h3'}
            hint={
              anchorFollows
                ? `Created automatically from the heading. To link directly to this section, use ${shopPath}.`
                : `To link directly to this section, use ${shopPath}. Changing it breaks existing links. Use lower-case letters, numbers and hyphens.`
            }
            error={err('id')}
          >
            {(p) => (
              <TextInput
                {...p}
                name={`${path}.id`}
                value={block.id ?? ''}
                maxLength={60}
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => {
                  onAnchorTyped()
                  const value = e.target.value.toLowerCase().replace(/\s+/g, '-')
                  update({ ...block, id: value } as Block)
                }}
              />
            )}
          </Field>
          {when}
        </>
      )
    }

    case 'quote':
      return (
        <>
          <WordsField
            id={`${id}-text`}
            name={`${path}.text`}
            label="Quotation"
            hint="Each sentence starts on a new line."
            value={block.text}
            onChange={(text) => update({ ...block, text })}
            error={err('text')}
            multiline
            rows={3}
            max={300}
          />
          <WordsField
            id={`${id}-cite`}
            name={`${path}.cite`}
            label="Attribution"
            hint="Name and role, for example Meera Iyer, who writes our guides."
            value={block.cite ?? ''}
            onChange={(cite) => update({ ...block, cite: cite || undefined })}
            error={err('cite')}
            max={100}
            optional
          />
          {when}
        </>
      )

    case 'list': {
      const items = block.items.map(asListItem)
      return (
        <>
          <Checkbox
            id={`${id}-ordered`}
            label="Numbered list"
            hint="Use for steps. Otherwise the list has bullets."
            checked={Boolean(block.ordered)}
            disabled={tools.readOnly}
            onChange={(e) => update({ ...block, ordered: e.target.checked || undefined })}
          />
          <RepeatList<ListItem>
            legend="Points"
            items={items}
            onChange={(next) => update({ ...block, items: next.map(storedListItem) })}
            itemLabel={pointLabel}
            newItem={tools.readOnly ? undefined : () => ({ text: '' })}
            addLabel="Add point"
            min={1}
            max={30}
            movable={!tools.readOnly}
            error={err('items')}
            render={(item, i, change) => (
              <>
                <WordsField
                  id={`${id}-item-${i}`}
                  name={`${path}.items.${i}${typeof block.items[i] === 'string' ? '' : '.text'}`}
                  label={`Point ${i + 1}`}
                  value={item.text}
                  onChange={(text) => change({ ...item, text })}
                  error={err(`items.${i}`) ?? err(`items.${i}.text`)}
                  multiline
                  rows={2}
                  max={400}
                  links
                />
                <OfferedNote offered={item.offered} />
                <SideOptions
                  id={`${id}-item-${i}-side`}
                  what="this point"
                  when={item.shownWhen}
                  onWhen={(shownWhen) => change({ ...item, shownWhen })}
                  whenError={err(`items.${i}.shownWhen`)}
                  wordings={[
                    {
                      label: 'the point',
                      value: item.oneSide,
                      onChange: (oneSide) => change({ ...item, oneSide }),
                      path: `${path}.items.${i}.oneSide`,
                      errors: { women: err(`items.${i}.oneSide.women`), men: err(`items.${i}.oneSide.men`) },
                      multiline: true,
                      max: 400,
                      links: true,
                    },
                  ]}
                />
              </>
            )}
          />
          {when}
        </>
      )
    }

    case 'table':
      return (
        <>
          <WordsField
            id={`${id}-caption`}
            name={`${path}.caption`}
            label="Caption"
            hint="What the table shows, for example Delivery times in working days. Read aloud to customers who cannot see the table."
            value={block.caption}
            onChange={(caption) => update({ ...block, caption })}
            error={err('caption')}
            max={120}
          />
          <TableColumns block={block} update={update} id={id} path={path} errors={errors} />
          <RepeatList<TableRow>
            legend="Rows"
            grouped
            hint="The first cell of each row is the row heading."
            items={block.rows.map(asTableRow)}
            onChange={(next) => update({ ...block, rows: next.map(storedTableRow) })}
            itemLabel={(row, r) => plainText(row.cells[0] ?? '').slice(0, 40) || `Row ${r + 1}`}
            newItem={tools.readOnly ? undefined : () => ({ cells: block.head.map(() => '') })}
            addLabel="Add row"
            min={1}
            max={80}
            movable={!tools.readOnly}
            error={err('rows')}
            render={(row, r, change) => (
              <>
                {err(`rows.${r}`) ? (
                  <p className={styles.error} role="alert">
                    <Icon name="alert" size={16} />
                    <span>{err(`rows.${r}`)}</span>
                  </p>
                ) : null}
                <div className={styles.cells}>
                  {block.head.map((heading, c) => {
                    const cellPath = Array.isArray(block.rows[r]) ? `rows.${r}.${c}` : `rows.${r}.cells.${c}`
                    return (
                      <Field key={c} id={`${id}-cell-${r}-${c}`} label={heading.trim() || `Column ${c + 1}`} error={err(cellPath)}>
                        {(p) => (
                          <TextInput
                            {...p}
                            name={`${path}.${cellPath}`}
                            value={row.cells[c] ?? ''}
                            maxLength={200}
                            inputMode={block.numeric?.[c] ? 'decimal' : undefined}
                            onChange={(e) => change({ ...row, cells: block.head.map((_, k) => (k === c ? e.target.value : (row.cells[k] ?? ''))) })}
                          />
                        )}
                      </Field>
                    )
                  })}
                </div>
                <OfferedNote offered={row.offered} />
                <SideOptions id={`${id}-row-${r}-side`} what="this row" when={row.shownWhen} onWhen={(shownWhen) => change({ ...row, shownWhen })} whenError={err(`rows.${r}.shownWhen`)} />
              </>
            )}
          />
          {when}
        </>
      )

    case 'dl':
      return (
        <>
          <RepeatList<{ term: string; text: string }>
            legend="Terms and descriptions"
            grouped
            hint="For example Telephone, with the number and opening hours."
            items={block.items}
            onChange={(next) => update({ ...block, items: next })}
            itemLabel={(item, i) => item.term || `Term ${i + 1}`}
            newItem={tools.readOnly ? undefined : () => ({ term: '', text: '' })}
            addLabel="Add term"
            min={1}
            max={20}
            movable={!tools.readOnly}
            error={err('items')}
            render={(item, i, change) => (
              <>
                <WordsField
                  id={`${id}-term-${i}`}
                  name={`${path}.items.${i}.term`}
                  label="Term"
                  value={item.term}
                  onChange={(term) => change({ ...item, term })}
                  error={err(`items.${i}.term`)}
                  max={40}
                />
                <WordsField
                  id={`${id}-desc-${i}`}
                  name={`${path}.items.${i}.text`}
                  label="Description"
                  value={item.text}
                  onChange={(text) => change({ ...item, text })}
                  error={err(`items.${i}.text`)}
                  multiline
                  rows={2}
                  max={300}
                  links
                />
              </>
            )}
          />
          {when}
        </>
      )

    case 'faq':
      return (
        <>
          <RepeatList<FaqItem>
            legend="Questions"
            grouped
            hint="Customers open a question to read its answer. Search engines may also show them."
            items={block.items}
            onChange={(next) => update({ ...block, items: next })}
            itemLabel={(item, i) => item.question.slice(0, 40) || `Question ${i + 1}`}
            newItem={tools.readOnly ? undefined : () => ({ question: '', answer: '' })}
            addLabel="Add question"
            min={1}
            max={20}
            movable={!tools.readOnly}
            error={err('items')}
            render={(item, i, change) => (
              <>
                <WordsField
                  id={`${id}-q-${i}`}
                  name={`${path}.items.${i}.question`}
                  label="Question"
                  value={item.question}
                  onChange={(question) => change({ ...item, question })}
                  error={err(`items.${i}.question`)}
                  max={160}
                />
                <WordsField
                  id={`${id}-a-${i}`}
                  name={`${path}.items.${i}.answer`}
                  label="Answer"
                  value={item.answer}
                  onChange={(answer) => change({ ...item, answer })}
                  error={err(`items.${i}.answer`)}
                  multiline
                  rows={4}
                  max={1200}
                  links
                />
                <OfferedNote offered={item.offered} />
              </>
            )}
          />
          {when}
        </>
      )

    case 'image':
      return (
        <>
          <FigureFields figure={block} onChange={(figure) => update({ ...block, ...figure })} id={id} path={path} errors={errors} frames={story && block.layout ? STORY_FRAMES[block.layout] : undefined} />
          <Field id={`${id}-layout`} label="Position on the page" hint={IMAGE_LAYOUTS.find((l) => l.value === (block.layout ?? 'wide'))?.hint}>
            {(p) => (
              <Select
                {...p}
                name={`${path}.layout`}
                value={block.layout ?? 'wide'}
                onChange={(e) => update({ ...block, layout: e.target.value === 'wide' ? undefined : (e.target.value as 'full' | 'aside') })}
              >
                {IMAGE_LAYOUTS.map((layout) => (
                  <option key={layout.value} value={layout.value}>
                    {layout.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {when}
        </>
      )

    case 'gallery':
      return (
        <>
          <RepeatList<Figure & { shownWhen?: Block['shownWhen'] }>
            legend="Photographs"
            hint="Two or three photographs side by side, each with a caption."
            items={block.images}
            onChange={(images) => update({ ...block, images })}
            itemLabel={(figure, i) => figure.title || `Photograph ${i + 1}`}
            newItem={tools.readOnly ? undefined : () => ({ src: '', alt: '' })}
            addLabel="Add photograph"
            min={2}
            max={3}
            movable={!tools.readOnly}
            error={err('images')}
            render={(figure, i, change) => (
              <>
                <FigureFields
                  figure={figure}
                  onChange={(next) => change({ ...figure, ...next })}
                  id={`${id}-g${i}`}
                  path={`${path}.images.${i}`}
                  errors={prefixed(errors, `images.${i}`)}
                  legend={`Photograph ${i + 1}`}
                  frames={GALLERY_FRAMES}
                />
                <SideOptions id={`${id}-g${i}-side`} what="this photograph" when={figure.shownWhen} onWhen={(shownWhen) => change({ ...figure, shownWhen })} whenError={err(`images.${i}.shownWhen`)} />
              </>
            )}
          />
          {when}
        </>
      )

    case 'button':
      return (
        <>
          <LinkField
            legend="Button"
            name={path}
            value={block}
            onChange={(link) => update({ ...block, ...link })}
            linkChoices={tools.linkChoices}
            facts={tools.facts}
            labelHint="For example Shop linen shirts."
            errors={{ label: err('label'), href: err('href') }}
          />
          {when}
        </>
      )

    case 'products':
      return (
        <>
          <WordsField
            id={`${id}-title`}
            name={`${path}.title`}
            label="Title"
            hint="Shown above the products, and hidden with them while none is in the shop."
            value={block.title ?? ''}
            onChange={(title) => update({ ...block, title: title || undefined })}
            error={err('title')}
            max={80}
            optional
          />
          <Field id={`${id}-from`} label="Products to show">
            {(p) => (
              <Select
                {...p}
                name={`${path}.from`}
                value={block.from}
                onChange={(e) => update(e.target.value === 'newest' ? { ...block, from: 'newest', count: block.count ?? 4 } : { ...block, from: 'picked' })}
              >
                <option value="picked">Products you choose</option>
                <option value="newest">Newest products in a collection</option>
              </Select>
            )}
          </Field>
          {block.from === 'picked' ? (
            <ProductPicker
              legend="Products"
              hint={`Up to ${PRODUCTS_MAX}, in order. Products that are not in the shop are left out.`}
              value={block.slugs.map(productFor)}
              onChange={(products) => {
                products.forEach(tools.rememberProduct)
                update({ ...block, slugs: products.map((product) => product.slug) })
              }}
              max={PRODUCTS_MAX}
              error={err('slugs')}
              itemErrors={prefixed(errors, 'slugs')}
            />
          ) : (
            <div className={styles.cells}>
              <Field id={`${id}-collection`} label="Collection" error={err('collection')}>
                {(p) => (
                  <Select {...p} name={`${path}.collection`} value={block.collection ?? ''} onChange={(e) => update({ ...block, collection: e.target.value || undefined })}>
                    <option value="">Choose collection</option>
                    {block.collection && !collections.some((c) => c.slug === block.collection) ? <option value={block.collection}>{block.collection} (removed)</option> : null}
                    {collections.map((collection) => (
                      <option key={collection.slug} value={collection.slug}>
                        {collection.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field id={`${id}-count`} label="Number of products" hint="Updates as products are published.">
                {(p) => (
                  <Select {...p} name={`${path}.count`} value={block.count ?? 4} onChange={(e) => update({ ...block, count: Number(e.target.value) as ProductsCount })}>
                    {PRODUCTS_COUNTS.map((count) => (
                      <option key={count} value={count}>
                        {count}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          )}
          {when}
        </>
      )

    case 'product': {
      const picked: PickedProduct[] = block.slug ? [productFor(block.slug)] : []
      return (
        <>
          <ProductPicker
            legend="Product"
            hint={story ? 'Shown beside the text, with its price and a link.' : 'Shown with its photograph, price and a link.'}
            value={picked}
            onChange={(products) => {
              const chosen = products[0]
              if (chosen) tools.rememberProduct(chosen)
              update({ ...block, slug: chosen?.slug ?? '' })
            }}
            min={0}
            max={1}
            error={err('slug')}
          />
          {when}
        </>
      )
    }

    case 'sizeChart':
      return (
        <>
          <Field id={`${id}-chart`} label="Size chart" hint="Uses the measurements in Catalogue, Size guide.">
            {(p) => (
              <Select
                {...p}
                name={`${path}.chart`}
                value={block.chart}
                onChange={(e) => update({ ...block, chart: e.target.value as typeof block.chart })}
              >
                {Object.entries(SIZE_CHART_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id={`${id}-unit`} label="Measurements in" hint="To show both units, add a second chart.">
            {(p) => (
              <Select {...p} name={`${path}.unit`} value={block.unit ?? 'cm'} onChange={(e) => update({ ...block, unit: e.target.value as 'cm' | 'in' })}>
                <option value="cm">Centimetres</option>
                <option value="in">Inches</option>
              </Select>
            )}
          </Field>
          {when}
        </>
      )
  }
}

/** The problems under a part of the section, with its prefix taken off. */
function prefixed(errors: Readonly<Record<string, string>>, prefix: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, message] of Object.entries(errors)) if (key.startsWith(`${prefix}.`)) out[key.slice(prefix.length + 1)] = message
  return out
}

/** The one-side wordings a section's own words can take. */
function wordingsFor(block: Block, path: string, errors: Readonly<Record<string, string>>, update: (next: Block) => void): WordingOption[] {
  const e = (key: string) => ({ women: errors[`${key}.women`], men: errors[`${key}.men`] })
  switch (block.type) {
    case 'p':
    case 'note':
      return [
        {
          label: block.type === 'p' ? 'the paragraph' : 'the note',
          value: block.oneSide,
          onChange: (oneSide) => update({ ...block, oneSide }),
          path: `${path}.oneSide`,
          errors: e('oneSide'),
          multiline: true,
          max: block.type === 'p' ? 1500 : 400,
          links: true,
        },
      ]
    case 'h2':
    case 'h3':
      return [{ label: 'the heading', value: block.oneSide, onChange: (oneSide) => update({ ...block, oneSide } as Block), path: `${path}.oneSide`, errors: e('oneSide'), max: 80 }]
    case 'quote':
      return [
        { label: 'the quotation', value: block.oneSide, onChange: (oneSide) => update({ ...block, oneSide }), path: `${path}.oneSide`, errors: e('oneSide'), multiline: true, max: 300 },
      ]
    case 'image':
      return [
        {
          label: 'the title',
          value: block.titleOneSide,
          onChange: (titleOneSide) => update({ ...block, titleOneSide }),
          path: `${path}.titleOneSide`,
          errors: e('titleOneSide'),
          max: 80,
        },
        {
          label: 'the caption',
          value: block.captionOneSide,
          onChange: (captionOneSide) => update({ ...block, captionOneSide }),
          path: `${path}.captionOneSide`,
          errors: e('captionOneSide'),
          multiline: true,
          max: 300,
        },
      ]
    default:
      return []
  }
}

/** A table's columns: each heading, whether it holds figures, moved or removed; Add column. */
function TableColumns({
  block,
  update,
  id,
  path,
  errors,
}: {
  block: Extract<Block, { type: 'table' }>
  update: (next: Block) => void
  id: string
  path: string
  errors: Readonly<Record<string, string>>
}) {
  const tools = useTools()
  const count = block.head.length
  return (
    <fieldset className={styles.columns}>
      <legend className={styles.statesLegend}>Columns</legend>
      <p className={styles.hint}>Two to eight. Tick Numbers for columns such as sizes or days, to align them on the right.</p>
      {errors.head || errors.numeric ? (
        <p className={styles.error} role="alert">
          <Icon name="alert" size={16} />
          <span>{errors.head ?? errors.numeric}</span>
        </p>
      ) : null}
      <ol className={styles.columnList}>
        {block.head.map((heading, c) => {
          const name = heading.trim() || `Column ${c + 1}`
          return (
            <li key={c} className={styles.column}>
              <Field id={`${id}-head-${c}`} label={`Column ${c + 1} heading`} error={errors[`head.${c}`]}>
                {(p) => (
                  <TextInput {...p} name={`${path}.head.${c}`} value={heading} maxLength={40} onChange={(e) => update({ ...block, head: block.head.map((h, k) => (k === c ? e.target.value : h)) })} />
                )}
              </Field>
              <div className={styles.columnTools}>
                <Checkbox
                  id={`${id}-numeric-${c}`}
                  label="Numbers"
                  checked={Boolean(block.numeric?.[c])}
                  disabled={tools.readOnly}
                  onChange={(e) => update({ ...block, numeric: block.head.map((_, k) => (k === c ? e.target.checked : Boolean(block.numeric?.[k]))) })}
                />
                {tools.readOnly ? null : (
                  <span className={styles.columnButtons}>
                    <button type="button" className={styles.control} disabled={c === 0} onClick={() => update(moveColumn(block, c, -1))} aria-label={`Move ${name} left`}>
                      <Icon name="chevron-down" size={16} className={styles.left} />
                    </button>
                    <button type="button" className={styles.control} disabled={c === count - 1} onClick={() => update(moveColumn(block, c, 1))} aria-label={`Move ${name} right`}>
                      <Icon name="chevron-down" size={16} className={styles.right} />
                    </button>
                    <button type="button" className={styles.control} disabled={count <= 2} onClick={() => update(removeColumn(block, c))} aria-label={`Remove ${name} and its cells`}>
                      <Icon name="close" size={16} />
                    </button>
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      {tools.readOnly || count >= 8 ? null : (
        <Button type="button" variant="secondary" onClick={() => update(addColumn(block))} icon={<Icon name="plus" size={16} />}>
          Add column
        </Button>
      )}
    </fieldset>
  )
}

/** A photograph as the picker gives it: another one starts from the middle of its frame. */
export function figureFrom(photo: PickedPhoto | null, before: Pick<Figure, 'src'>): Partial<Figure> & { src: string; alt: string } {
  if (!photo) return { src: '', width: undefined, height: undefined, alt: '', position: undefined }
  return { src: photo.src, width: photo.width, height: photo.height, alt: photo.alt, ...(photo.src === before.src ? {} : { position: undefined }) }
}

/** The shapes a photograph is cropped to: in a gallery, and in a story by its place (elsewhere it is shown whole). */
const GALLERY_FRAMES: readonly CropFrame[] = [{ label: 'In the gallery', aspect: 4 / 5 }]
const STORY_FRAMES: Record<'full' | 'aside' | 'wide', readonly CropFrame[] | undefined> = {
  full: [{ label: 'Across the page', aspect: 3 / 2 }],
  aside: [{ label: 'Beside the text', aspect: 4 / 5 }],
  wide: undefined,
}

/** A photograph (PhotoPicker), its crop where the shop crops it, its title in italic and its caption. */
function FigureFields({
  figure,
  onChange,
  id,
  path,
  errors,
  legend = 'Photograph',
  frames,
}: {
  figure: Figure
  onChange: (next: Partial<Figure>) => void
  id: string
  path: string
  errors: Readonly<Record<string, string>>
  legend?: string
  /** The frames the shop crops it to, when it does: where the crop is chosen. */
  frames?: readonly CropFrame[]
}) {
  const tools = useTools()
  return (
    <>
      <PhotoPicker
        legend={legend}
        value={figure.src ? { src: figure.src, width: figure.width, height: figure.height, alt: figure.alt } : null}
        onChange={(photo) => onChange(figureFrom(photo, figure))}
        errors={{ src: errors.src ?? errors.width, alt: errors.alt }}
        canUpload={tools.canUpload && !tools.readOnly}
        name={path}
      />
      {frames && figure.src ? <CropPicker legend="Crop" photo={figure} value={figure.position} onChange={(position) => onChange({ position })} frames={frames} error={errors.position} /> : null}
      <WordsField
        id={`${id}-title`}
        name={`${path}.title`}
        label="Title"
        hint="Shown in italics before the caption, for example The Oxford Shirt."
        value={figure.title ?? ''}
        onChange={(title) => onChange({ title: title || undefined })}
        error={errors.title}
        max={80}
        optional
      />
      <WordsField
        id={`${id}-caption`}
        name={`${path}.caption`}
        label="Caption"
        hint="What the photograph shows, with the model’s height and size if there is one."
        value={figure.caption ?? ''}
        onChange={(caption) => onChange({ caption: caption || undefined })}
        error={errors.caption}
        multiline
        rows={2}
        max={300}
        optional
      />
    </>
  )
}
