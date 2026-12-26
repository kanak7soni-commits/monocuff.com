import Image from 'next/image'
import Link from 'next/link'
import { Fragment, type CSSProperties } from 'react'
import { itemText, rowCells } from '@/content/text'
import { PRODUCTS_MAX, type Block, type Figure, type SizeChartKey } from '@/content/types'
import { coverSizes, cropStyle, editorialImage, photoCredit } from '@/lib/images'
import { isSpecialCollection, type SpecialCollection } from '@/lib/listing'
import { sizeChartTable, type SizeCharts } from '@/lib/site/size-charts'
import { afterDropCap } from '@/lib/typeset'
import { cardImageSizes, lowStockOf, stockLine } from '@/lib/product-display'
import type { ListFilter, ProductCardData } from '@/server/catalog'
import { Accordion } from '@/ui/Accordion'
import { Button } from '@/ui/Button'
import { Notice } from '@/ui/Notice'
import { Price } from '@/ui/Price'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Typeset } from '@/ui/Typeset'
import { InlineText } from './InlineText'
import styles from './Blocks.module.css'

/* ───────────────────────── Blocks ───────────────────────── */

export interface ContentBlocksProps {
  blocks: Block[]
  /**
   * `page`: help, legal and house pages, set in the shop face for reading at 16 px.
   * `story`: journal stories, editorial text in the house face at 21 px with a drop cap, a
   * right-hand column for asides and the product, and photographs across the page.
   */
  variant?: 'page' | 'story'
  /** Catalogue cards for `product` blocks, by slug. A block whose product is missing is left out. */
  products?: Record<string, ProductCardData>
  /**
   * The live size charts for `sizeChart` blocks (getSizeCharts() in src/server/site). Without
   * them the starting charts (src/content/size-charts.ts) are drawn.
   */
  sizeCharts?: SizeCharts
  /** The sections have the whole page's width (a campaign page): a row of products runs four across. */
  roomy?: boolean
  className?: string
}

/** "The Linen Shirt" → "Shop the Linen Shirt" */
export function shopLabel(name: string): string {
  return `Shop ${name.startsWith('The ') ? `the ${name.slice(4)}` : name}`
}

/**
 * A pull quote's sentences, each set on a line of its own as on the Journal board ("…looking
 * inside it. / That is why we bind every seam."). Text with one sentence stays whole.
 */
export function quoteLines(text: string): string[] {
  return text
    .split(/(?<=[.?!’”])\s+(?=[A-Z‘“])/)
    .map((line) => line.trim())
    .filter(Boolean)
}

/**
 * The ids of a page's questions, tables and rows of products: each from its words, or its number on the page where
 * they have no letters of the Latin alphabet, and a number after one the page has already.
 */
export function blockIds(blocks: readonly Block[]): Map<Block, string[]> {
  const taken = new Set(blocks.flatMap((block) => (block.type === 'h2' || block.type === 'h3' ? [block.id] : [])))
  const numbers: Record<string, number> = {}
  const idFor = (kind: string, words: string, prefix = '') => {
    numbers[kind] = (numbers[kind] ?? 0) + 1
    const word = slugify(words)
    const own = word ? `${prefix}${word}` : `${kind}-${numbers[kind]}`
    let id = own
    for (let n = 2; taken.has(id); n++) id = `${own}-${n}`
    taken.add(id)
    return id
  }
  return new Map(
    blocks.flatMap((block): [Block, string[]][] =>
      block.type === 'faq'
        ? [[block, block.items.map((item) => idFor('question', item.question))]]
        : block.type === 'table'
          ? [[block, [idFor('table', block.caption, 'table-')]]]
          : block.type === 'products' && block.title
            ? [[block, [idFor('products', block.title, 'products-')]]]
            : [],
    ),
  )
}

/** A stable anchor for a question ("How long does delivery take?" → "how-long-does-delivery-take"). */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 64)
}

const isAside = (block: Block) => block.type === 'product' || (block.type === 'image' && block.layout === 'aside')
const isWide = (block: Block) =>
  block.type === 'gallery' || block.type === 'quote' || block.type === 'products' || (block.type === 'image' && block.layout !== 'aside')

/**
 * Renders the content model (src/content/types.ts). Every block is plain semantic HTML: headings
 * with anchors, lists, tables with captions that scroll inside their own box on phones, notes,
 * term lists, questions as an accordion, captioned photographs and the pull quote.
 */
export function ContentBlocks({ blocks: given, variant = 'page', products = {}, sizeCharts, roomy = false, className }: ContentBlocksProps) {
  // A size chart is drawn as the table it stands for: from the charts given, or read live where it is drawn (LiveSizeChart).
  const blocks = sizeCharts && given.some((b) => b.type === 'sizeChart') ? given.map((b) => (b.type === 'sizeChart' ? sizeChartTable(sizeCharts, b.chart, b.unit) : b)) : given
  const ids = blockIds(blocks)
  if (variant === 'story') return <StoryBlocks blocks={blocks} ids={ids} products={products} className={className} />
  // A photograph among the first few blocks is on screen as the page opens (the About page's).
  const leadImage = blocks.findIndex((block) => block.type === 'image')
  return (
    <div className={[styles.page, roomy ? styles.roomy : null, className].filter(Boolean).join(' ')}>
      {blocks.map((block, index) => (
        <BlockView key={index} block={block} ids={ids.get(block)} variant="page" products={products} roomy={roomy} eager={index === leadImage && index < 3} />
      ))}
    </div>
  )
}

/**
 * Journal stories: text runs sit in a 700 px column on the right of the page, with asides (a
 * photograph or the product) in the column beside them; galleries, wide photographs and the pull
 * quote break across the page between runs, as on the Journal board.
 */
function StoryBlocks({ blocks, ids, products, className }: { blocks: Block[]; ids: Map<Block, string[]>; products: Record<string, ProductCardData>; className?: string }) {
  const segments: { wide: boolean; blocks: Block[] }[] = []
  for (const block of blocks) {
    const last = segments.at(-1)
    if (isWide(block)) segments.push({ wide: true, blocks: [block] })
    else if (last && !last.wide) last.blocks.push(block)
    else segments.push({ wide: false, blocks: [block] })
  }
  let firstParagraph = true
  let gallery = 0

  return (
    <div className={className ? `${styles.story} ${className}` : styles.story}>
      {segments.map((segment, segmentIndex) => {
        if (segment.wide) {
          const block = segment.blocks[0]!
          const uneven = block.type === 'gallery' ? gallery++ % 2 === 1 : false
          return <BlockView key={segmentIndex} block={block} ids={ids.get(block)} variant="story" products={products} uneven={uneven} roomy />
        }
        const textCount = segment.blocks.filter((b) => !isAside(b)).length
        let textBefore = 0
        let asides = 0
        return (
          <div key={segmentIndex} className={styles.run}>
            {segment.blocks.map((block, index) => {
              if (isAside(block)) {
                // The first aside of a run sits at its top, as on the Journal board; a later one sits
                // beside the text that follows it. Each runs down to the end of the run.
                const start = asides++ === 0 ? 1 : Math.min(textBefore, Math.max(textCount - 1, 0)) + 1
                const span = Math.max(1, textCount - start + 1)
                return (
                  <div key={index} className={styles.asideCell} style={{ '--row': `${start} / span ${span}` } as CSSProperties}>
                    <BlockView block={block} variant="story" products={products} />
                  </div>
                )
              }
              textBefore += 1
              const lede = block.type === 'p' && firstParagraph
              if (lede) firstParagraph = false
              return <BlockView key={index} block={block} ids={ids.get(block)} variant="story" products={products} lede={lede} />
            })}
          </div>
        )
      })}
    </div>
  )
}

interface BlockViewProps {
  block: Block
  /** Its ids on the page (`blockIds`). */
  ids?: string[]
  variant: 'page' | 'story'
  products: Record<string, ProductCardData>
  lede?: boolean
  uneven?: boolean
  roomy?: boolean
  /** A photograph block loads at once (it is near the top of the page). */
  eager?: boolean
}

function BlockView({ block, ids = [], variant, products, lede = false, uneven = false, roomy = false, eager = false }: BlockViewProps) {
  const story = variant === 'story'
  switch (block.type) {
    case 'p':
      return (
        <p className={lede ? `${styles.p} ${styles.lede}` : styles.p}>
          <InlineText text={lede ? afterDropCap(block.text) : block.text} />
        </p>
      )
    case 'h2':
      return (
        <h2 id={block.id} className={styles.h2}>
          <Typeset text={block.text} />
        </h2>
      )
    case 'h3':
      return (
        <h3 id={block.id} className={styles.h3}>
          <Typeset text={block.text} />
        </h3>
      )
    case 'list': {
      const items = block.items.map((item, i) => (
        <li key={i}>
          <InlineText text={itemText(item)} />
        </li>
      ))
      return block.ordered ? <ol className={styles.list}>{items}</ol> : <ul className={styles.list}>{items}</ul>
    }
    case 'table':
      return <ContentTable block={block} id={ids[0]} />
    case 'sizeChart':
      // The size charts as they are now (Catalogue, Size guide in the office).
      return <LiveSizeChart chart={block.chart} unit={block.unit} />
    case 'note':
      return (
        <Notice tone="info" className={styles.note}>
          <InlineText text={block.text} />
        </Notice>
      )
    case 'dl':
      return (
        <dl className={styles.dl}>
          {block.items.map((item, i) => (
            <div key={i} className={styles.dlRow}>
              <dt>
                <Typeset text={item.term} />
              </dt>
              <dd>
                <InlineText text={item.text} />
              </dd>
            </div>
          ))}
        </dl>
      )
    case 'faq':
      return (
        <Accordion
          className={styles.faq}
          items={block.items.map((item, i) => ({
            id: ids[i] ?? slugify(item.question),
            title: item.question,
            content: (
              <p className={styles.answer}>
                <InlineText text={item.answer} />
              </p>
            ),
          }))}
        />
      )
    case 'image': {
      const layout = block.layout ?? 'wide'
      // A story crops its photographs to frames (Blocks.module.css): 3 : 2 across the text, 4 : 5
      // beside it from 1080 px. A photograph wider than its frame is fetched wider to stay sharp.
      const photo = editorialImage(block)
      const sizes = story
        ? layout === 'aside'
          ? `${coverSizes('(min-width: 1080px) 340px', photo, 4 / 5)}, (min-width: 768px) 680px, 92vw`
          : layout === 'full'
            ? coverSizes('(min-width: 1440px) 1312px, 92vw', photo, 3 / 2)
            : coverSizes('(min-width: 1440px) 1120px, (min-width: 1080px) 78vw, 92vw', photo, 3 / 2)
        : layout === 'aside'
          ? '(min-width: 1080px) 300px, 92vw'
          : roomy && layout === 'full'
            ? '(min-width: 1440px) 1312px, 92vw'
            : '(min-width: 1080px) 720px, 92vw'
      return <FigureView figure={block} sizes={sizes} eager={eager} className={styles[`image-${layout}`]} />
    }
    case 'gallery':
      return (
        <div className={uneven ? `${styles.gallery} ${styles.uneven}` : styles.gallery}>
          {block.images.map((figure, i) => (
            <FigureView
              key={i}
              figure={figure}
              // Gallery photographs fill 4 : 5 frames.
              sizes={coverSizes(
                story || roomy ? '(min-width: 1440px) 656px, (min-width: 768px) 46vw, 92vw' : '(min-width: 1080px) 350px, (min-width: 768px) 46vw, 92vw',
                editorialImage(figure),
                4 / 5,
              )}
              className={styles.galleryFigure}
            />
          ))}
        </div>
      )
    case 'quote':
      return (
        <figure className={styles.quote}>
          <ChalkBracket />
          <blockquote className={styles.quoteText}>
            <p>
              {quoteLines(block.text).map((line, i) => (
                <Fragment key={i}>
                  {i > 0 ? <br /> : null}
                  <Typeset text={line} />
                </Fragment>
              ))}
            </p>
          </blockquote>
          {block.cite ? <figcaption className={styles.cite}><Typeset text={block.cite} /></figcaption> : null}
        </figure>
      )
    case 'button':
      return (
        <p className={styles.buttonRow}>
          <Button href={block.href} variant="secondary">
            <Typeset text={block.label} />
          </Button>
        </p>
      )
    case 'products':
      return <LiveProducts block={block} id={ids[0]} roomy={roomy} />
    case 'product': {
      const product = products[block.slug]
      if (!product) return null
      // The shirt's main picture, its front: the second picture a card shows on hover is the
      // back, which would leave the guide's only picture of the shirt without its buttons.
      const image = product.image
      return (
        <aside aria-label={product.name} className={styles.product}>
          <Link href={product.href} tabIndex={-1} aria-hidden="true" className={styles.productImage}>
            <Image src={image.src} width={image.width} height={image.height} alt="" sizes="(min-width: 1080px) 340px, 37vw" />
          </Link>
          <div className={styles.productBody}>
            <p className={styles.productTitle}>
              <span className={styles.productName}>
                <Typeset text={product.name} />
              </span>
              <span className={styles.productFabric}>
                <Typeset text={product.fabricLine} />
              </span>
            </p>
            <Price amount={product.price} was={product.priorPrice} />
            <Button href={product.href} variant={story ? 'primary' : 'secondary'} fullWidth className={styles.productButton}>
              <Typeset text={shopLabel(product.name)} />
            </Button>
          </div>
        </aside>
      )
    }
  }
}

/** Digits only ("84", "1 200"): the only cells set in tabular figures (DESIGN.md §5.2). "31.5" and "36–38" keep proportional figures. */
const DIGITS_ONLY = /^[\d\s]+$/

/**
 * A size chart drawn from the size charts as they are now (Catalogue, Size guide in the office):
 * getSizeCharts() is cached in the static shell and expired when the charts are saved, so the size
 * guide page follows them at once. Read only where a page has a chart, so other pages never load it.
 */
async function LiveSizeChart({ chart, unit }: { chart: SizeChartKey; unit?: 'cm' | 'in' }) {
  const { getSizeCharts } = await import('@/server/site')
  return <ContentTable block={sizeChartTable(await getSizeCharts(), chart, unit)} />
}

/**
 * A row of products as the shop sells them now: the ones chosen, in order, or the newest of a
 * collection, with their stock lines. Nothing, its title included, while none of them is in the shop.
 */
async function LiveProducts({ block, id, roomy }: { block: Extract<Block, { type: 'products' }>; id?: string; roomy: boolean }) {
  const [{ listProducts }, { getCardStock }, { getSettings }] = await Promise.all([import('@/server/catalog'), import('@/server/editorial'), import('@/server/site')])
  const products = await listProducts(productsFilter(block))
  if (!products.length) return null
  const [stock, settings] = await Promise.all([getCardStock(products.map((product) => product.id)), getSettings()])
  const low = lowStockOf(settings.policies)
  const columns = productsColumns(products.length, roomy)
  return (
    <section className={styles.products} aria-label={block.title ? undefined : 'Products'} aria-labelledby={block.title ? id : undefined}>
      {block.title ? (
        <h2 id={id} className={styles.h2}>
          <Typeset text={block.title} />
        </h2>
      ) : null}
      <ProductGrid columns={columns} label={block.title}>
        {products.map((product) => (
          <ProductCard key={product.id} product={product} stockLine={stock[product.id] ? stockLine(stock[product.id]!, low) : null} sizes={cardImageSizes(columns)} />
        ))}
      </ProductGrid>
    </section>
  )
}

/** The collections that are views across the categories: what each holds of the whole shop. */
const ACROSS_CATEGORIES: Record<SpecialCollection, ListFilter> = { 'new-in': { isNew: true }, sale: { onSale: true }, all: {} }

/** What a Products section shows of the catalogue: the products chosen, or a collection's newest. */
export function productsFilter(block: Extract<Block, { type: 'products' }>): ListFilter {
  if (block.from === 'picked') return { side: 'men', slugs: block.slugs, limit: PRODUCTS_MAX }
  const { collection = '' } = block
  return { side: 'men', ...(isSpecialCollection(collection) ? ACROSS_CATEGORIES[collection] : { category: collection }), sort: 'new', limit: block.count ?? 4 }
}

/** Cards across: in the page's whole width four, or three where that leaves the last row fuller; beside a side list, three or two. */
function productsColumns(count: number, roomy: boolean) {
  const three = count === 3 || count === 5 || count === 6
  const narrow = count === 2 || count === 4 ? 2 : 3
  return { phone: count === 1 ? 1 : 2, tablet: narrow, desktop: roomy ? (three || count < 3 ? 3 : 4) : narrow } as const
}

function ContentTable({ block, id }: { block: Extract<Block, { type: 'table' }>; id?: string }) {
  const captionId = id ?? `table-${slugify(block.caption)}`
  const numeric = (i: number) => Boolean(block.numeric?.[i])
  // A table of measurements or of two columns keeps its natural width, so it scrolls on a phone only
  // when its columns do not fit; more columns of sentences keep a minimum width to stay readable.
  const natural = block.head.length < 3 || (block.numeric?.some(Boolean) ?? false)
  return (
    // A region that can be scrolled with the keyboard, named by the table's caption.
    <div className={styles.tableScroll} role="region" aria-labelledby={captionId} tabIndex={0}>
      <table className={natural ? `${styles.table} ${styles.natural}` : styles.table}>
        <caption id={captionId} className={styles.caption}>
          <Typeset text={block.caption} />
        </caption>
        <thead>
          <tr>
            {block.head.map((cell, i) => (
              <th key={i} scope="col" className={numeric(i) ? styles.numeric : undefined}>
                <Typeset text={cell} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, r) => (
            <tr key={r}>
              {rowCells(row).map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row">
                    <InlineText text={cell} />
                  </th>
                ) : (
                  <td key={i} className={numeric(i) ? (DIGITS_ONLY.test(cell) ? `${styles.numeric} num` : styles.numeric) : undefined}>
                    <InlineText text={cell} />
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export interface FigureViewProps {
  figure: Figure
  sizes: string
  className?: string
  /** Load at once: only for the largest photograph above the fold. */
  preload?: boolean
  /** Load without waiting for it to near the screen, at normal priority (a photograph near the top). */
  eager?: boolean
}

/**
 * The caption under a picture: its own words, then what src/data/images.json says of a built-in one
 * (`photoCredit`): for a generated stand-in (a flat-lay or a swatch, STITCHFORD.md §2.7), that it is an
 * illustration; for a photograph, who took it (DESIGN.md §14: a caption ends with the credit). Words
 * that already say it are not repeated. A photograph that replaces a stand-in loses the note by
 * itself, and a drawing or an uploaded photograph adds nothing.
 */
export function figureCaption(figure: Pick<Figure, 'src' | 'caption'>): string | null {
  const caption = figure.caption?.trim() || null
  const end = photoCredit(figure.src)
  if (!end || caption?.includes(end)) return caption
  return caption ? `${caption} ${end}` : end
}

/** A captioned photograph: the title in italic, then the caption, as on the boards. */
export function FigureView({ figure, sizes, className, preload = false, eager = false }: FigureViewProps) {
  const { src, width, height } = editorialImage(figure)
  const caption = figureCaption(figure)
  // A technical drawing is an SVG, served as it is (the image optimiser takes photographs only).
  const drawing = /\.svg$/i.test(src)
  return (
    <figure className={className ? `${styles.figure} ${className}` : styles.figure}>
      <div className={drawing ? `${styles.frame} ${styles.drawn}` : styles.frame}>
        <Image
          src={src}
          width={width}
          height={height}
          alt={figure.alt}
          sizes={sizes}
          style={cropStyle(figure)}
          unoptimized={drawing}
          {...(preload ? ({ preload: true, fetchPriority: 'high' } as const) : ({ loading: eager ? 'eager' : 'lazy' } as const))}
        />
      </div>
      {figure.title || caption ? (
        <figcaption className={styles.figcaption}>
          {figure.title ? (
            <i className={styles.figureTitle}>
              <Typeset text={figure.title} />
            </i>
          ) : null}
          {figure.title && caption ? ' ' : null}
          {caption ? <Typeset text={caption} /> : null}
        </figcaption>
      ) : null}
    </figure>
  )
}

/** The hand mark beside a pull quote: a running stitch down its side, in the hand mark's colour (DESIGN.md §7.5). */
function ChalkBracket() {
  return (
    <svg className={styles.bracket} viewBox="0 0 40 200" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M34 4 C14 6 9 20 9 100 C9 180 14 194 34 196" fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
