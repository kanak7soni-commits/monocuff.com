import type { CSSProperties } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { coverSizes, editorialImage, ILLUSTRATION_NOTE, isIllustration } from '@/lib/images'
import { sentenceName } from '@/lib/listing'
import { cardImageSizes, nameWithFabric, stockLine, type LowStock } from '@/lib/product-display'
import { swatchAlt, swatchCaption } from '@/lib/site/catalogue'
import type { HomeDocument } from '@/lib/site/content'
import { fabricStoryFor, itemsRowForm, type HomeWord } from '@/lib/site/home'
import { derivedSettings, type SiteSettings } from '@/lib/site/settings'
import type { ShopScope } from '@/lib/sides'
import { getCategories, getFabrics, getProduct } from '@/server/catalog'
import { getCardStock } from '@/server/editorial'
import { photographCredit, type CategoryPicture, type HomePicks, type ItemsRow, type MakingBand, type ServicesBand, type WordsBand } from '@/server/site/home'
import type { Side } from '@/theme/store'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { LayPlan } from '@/ui/LayPlan'
import { PatternPaper } from '@/ui/PatternPaper'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { inSentence } from '@/ui/ShopTheLook/words'
import { StoryCard } from '@/ui/StoryCard'
import { Typeset } from '@/ui/Typeset'
import styles from './home.module.css'

/*
 * The sections of the home page below its first screen, each drawn by itself so the owner can hide it
 * or move it (Site, Home page): the shop's own (Shop by category, the featured fabric, Why choose us,
 * Services, From the journal) and those staff add (Photograph and text, Row of products). HomeView draws
 * them in the stored order. Each brings its own space above it, so any order keeps the page's rhythm.
 * Every catalogue read takes the page's scope: the live one on the shop, the proposed one in the
 * office's preview (spec/SIDES.md §20.8).
 */

const items = (n: number) => (n === 1 ? '1 item' : `${n} items`)

/** Shop by category: every category with products on sale but those left out of the page, a photograph beside it from 768 px. Left out while none remains. */
export async function CategoriesSection({ side, picture, list, title, scope }: { side: Side; picture: CategoryPicture | null; list: HomeDocument['categoryList']; title: string; scope: ShopScope }) {
  const [categories, product] = await Promise.all([getCategories(side, scope), picture && 'slug' in picture ? getProduct(picture.slug, scope) : null])
  const shownCategories = categories.filter((c) => c.count > 0 && !list?.leftOut.includes(c.slug))
  if (!shownCategories.length) return null
  const feature = picture && 'photo' in picture ? <PhotoFeature picture={picture} /> : product ? <ProductFeature product={product} position={picture?.position} /> : null
  return (
    <section aria-labelledby="home-categories" className={`page-width ${styles.section}`}>
      <h2 id="home-categories" className={`${styles.h2} ${styles.categoriesTitle}`}>
        <Typeset text={title} />
      </h2>
      <div
        className={feature ? styles.categories : `${styles.categories} ${styles.categoriesAlone}`}
        style={{ '--category-rows': shownCategories.length } as CSSProperties}
      >
        <ul className={styles.categoryList}>
          {shownCategories.map((c) => (
            <li key={c.slug}>
              <Link href={`/${side}/${c.slug}`} className={styles.categoryRow}>
                <span className={styles.categoryName}>
                  <Typeset text={c.name} />
                </span>
                <span className={styles.categoryMeta}>
                  {list?.counts === false ? null : items(c.count)}
                  <Icon name="chevron-right" size={16} className={styles.chevron} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {feature}
      </div>
    </section>
  )
}

/** The featured fabric: its swatch, words and facts from the catalogue. Left out while no fabric has a product on sale. */
export async function FabricSection({ chosen, words, storeName, scope }: { chosen: string | undefined; words: Record<HomeWord, string>; storeName: string; scope: ShopScope }) {
  const fabrics = await getFabrics(scope)
  const fabric = fabricStoryFor(chosen, fabrics)
  if (!fabric) return null
  const caption = swatchCaption(fabric, await photographCredit(fabric.swatchImage, storeName))
  return (
    <section aria-labelledby="home-fabric" className={`page-width ${styles.section} ${styles.fabricStory}`}>
      <FabricSwatch fabric={fabric} caption={caption} />
      <div className={styles.fabricWords}>
        <p className={styles.eyebrow}>
          <Typeset text={words.fabric} />
        </p>
        <h2 id="home-fabric" className={styles.h2}>
          <Typeset text={fabric.name} />
        </h2>
        <p className={styles.fabricText}>
          <Typeset text={fabric.description} />
        </p>
        <dl className={styles.fabricFacts}>
          <div>
            <dt>Origin</dt>
            <dd>
              <Typeset text={fabric.origin} />
            </dd>
          </div>
          {fabric.weight ? (
            <div>
              <dt>Weight</dt>
              <dd>
                <Typeset text={fabric.weight} />
              </dd>
            </div>
          ) : null}
          {fabric.usedFor ? (
            <div>
              <dt>Used for</dt>
              <dd>
                <Typeset text={fabric.usedFor} />
              </dd>
            </div>
          ) : null}
        </dl>
        <p className={styles.fabricLinks}>
          <Link href={`/fabrics/${fabric.slug}`} className={styles.textLink}>
            <span>
              <Typeset text={words.fabricLink || `Shop ${sentenceName(fabric)}`} /> ({fabric.count})
            </span>
          </Link>
          <Link href="/fabrics" className={styles.textLink}>
            <span>
              <Typeset text={words.fabricsLink} /> ({fabrics.length})
            </span>
          </Link>
        </p>
      </div>
    </section>
  )
}

/** Why choose us (DESIGN.md §7's inverse band): the title and its facts; beside them a shirt's lay plan on marker paper, never text on it, or a photograph, or nothing. */
export function MakingSection({ making }: { making: MakingBand }) {
  const beside = making.beside ?? 'drawing'
  const photo = beside === 'photo' ? making.photo : undefined
  const image = photo ? editorialImage(photo) : null
  return (
    <section aria-labelledby="home-making" className={`inverse ${styles.dark}`}>
      <div className={beside === 'none' ? 'page-width' : `page-width ${styles.makingInner}`}>
        <div className={styles.makingWords}>
          <h2 id="home-making" className={styles.makingTitle}>
            <Typeset text={making.title} />
          </h2>
          <ul className={styles.makingFacts}>
            {making.facts.map((fact) => (
              <li key={fact.title}>
                <h3 className={styles.makingFact}>
                  <Typeset text={fact.title} />
                </h3>
                <p className={styles.makingText}>
                  <Typeset text={fact.text} />
                </p>
              </li>
            ))}
          </ul>
        </div>
        {photo && image ? (
          <figure className={styles.makingFigure}>
            <div className={styles.makingFrame}>
              <Image
                src={image.src}
                width={image.width}
                height={image.height}
                alt={photo.alt}
                // Under the words at 3 : 2, or, from 1080 px, a third of the page beside them, as tall as they are.
                sizes={coverSizes('(min-width: 1440px) 420px, (min-width: 1080px) 30vw, 92vw', image, [1, 1, 3 / 2])}
                className={styles.makingImage}
                style={photo.position ? { objectPosition: photo.position } : undefined}
              />
            </div>
            {making.credit ? <figcaption className={styles.wordsCredit}>{making.credit}</figcaption> : null}
          </figure>
        ) : null}
        {beside === 'drawing' ? (
          <PatternPaper className={styles.makingPaper}>
            <LayPlan />
          </PatternPaper>
        ) : null}
      </div>
    </section>
  )
}

/** Services: the owner's rows (delivery and returns to start with), each opening its page, and size assistance with the WhatsApp link. */
export function ServicesSection({ services, assistance: assistanceTitle, settings }: { services: ServicesBand; assistance: string; settings: SiteSettings }) {
  const { whatsappHref, phoneHref } = derivedSettings(settings)
  const { rows, assistance } = services
  const count = rows.length + (assistance.shown ? 1 : 0)
  if (!count) return null
  return (
    <section aria-labelledby="home-services" className={`page-width ${styles.section} ${styles.services}`}>
      <h2 id="home-services" className={styles.h2}>
        <Typeset text={services.title} />
      </h2>
      {/* As many columns as rows on computers; four and five go two by two on tablets. */}
      <ul className={styles.servicesList} style={{ '--services': count, '--services-tablet': count > 3 ? 2 : count } as CSSProperties}>
        {rows.map((row, index) => {
          const words = (
            <span className={styles.serviceText}>
              <span className={styles.serviceName}>
                <Typeset text={row.name} />
              </span>
              <span className={styles.serviceDetail}>
                <Typeset text={row.text} />
              </span>
            </span>
          )
          return (
            <li key={index}>
              {row.href ? (
                <Link href={row.href} className={`${styles.serviceRow} ${styles.serviceLink}`}>
                  {words}
                  <Icon name="chevron-right" size={16} className={styles.serviceChevron} />
                </Link>
              ) : (
                <div className={styles.serviceRow}>{words}</div>
              )}
            </li>
          )
        })}
        {assistance.shown ? (
          <li className={styles.serviceHelp}>
            <span className={styles.serviceText}>
              <span className={styles.serviceName}>
                <Typeset text={assistanceTitle} />
              </span>
              {assistance.text ? (
                <span className={styles.serviceDetail}>
                  <Typeset text={assistance.text} />
                </span>
              ) : null}
            </span>
            {!whatsappHref ? (
              <a href={phoneHref} className={styles.textLink}>
                <Typeset text={`Call ${settings.contact.clientServices.phone}`} />
              </a>
            ) : assistance.whatsappLink ? (
              <a href={whatsappHref} className={styles.textLink}>
                {assistance.whatsappLink}
              </a>
            ) : null}
          </li>
        ) : null}
      </ul>
    </section>
  )
}

/** From the journal: one story leads, up to three beside it. Left out while the journal has none. */
export function JournalSection({ side, journal, words, scope }: { side: Side; journal: HomePicks['journal']; words: Record<HomeWord, string>; scope: ShopScope }) {
  const { lead: leadStory, rows: moreStories } = journal
  if (!leadStory) return null
  // One-side shops name no side above a story: its category, as on the journal (spec/SIDES.md §5).
  const storyKicker = (story: { category: string }) => (scope.only ? story.category : undefined)
  return (
    <section aria-labelledby="home-journal" className={`page-width ${styles.section}`}>
      <div className={styles.sectionHead}>
        <h2 id="home-journal" className={styles.h2}>
          <Typeset text={words.journal} />
        </h2>
        <Link href="/journal" className={styles.textLink}>
          {words.journalLink}
        </Link>
      </div>
      <div className={styles.journal}>
        <StoryCard
          story={leadStory}
          variant="lead"
          side={side}
          kicker={storyKicker(leadStory)}
          // Beside the list of stories once the band is wide enough for both, full width before;
          // alone, seven twelfths of the band beside its words from 1080 px.
          sizes={moreStories.length ? '(min-width: 1440px) 790px, (min-width: 976px) 56vw, 92vw' : '(min-width: 1440px) 750px, (min-width: 1080px) 54vw, 92vw'}
          standfirst={moreStories.length === 0}
          className={moreStories.length ? styles.leadStory : `${styles.leadStory} ${styles.leadAlone}`}
        />
        {moreStories.length ? (
          <ul role="list" className={styles.storyList}>
            {moreStories.map((story) => (
              <li key={story.slug}>
                <StoryCard story={story} variant="row" side={side} kicker={storyKicker(story)} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  )
}

/**
 * Photograph and text: a heading, a paragraph and up to two links beside or under a photograph; without
 * one, the heading beside its words. On the page's ground, or across the page on the dark green.
 */
export function WordsSection({ band, id }: { band: WordsBand; id: string }) {
  const { heading, text, primary, secondary, photo, place, credit } = band
  const dark = band.ground === 'dark'
  const above = place === 'above'
  const image = photo ? editorialImage(photo) : null
  // From 768 px beside the words the photograph takes seven twelfths at 3 : 2, above them the full width at 5 : 2; on phones 4 : 5 and 3 : 2.
  const sizes = above ? '(min-width: 1440px) 1312px, (min-width: 768px) 92vw, 92vw' : '(min-width: 1440px) 730px, (min-width: 768px) 52vw, 92vw'
  const actions =
    primary || secondary ? (
      <div className={styles.introActions}>
        {primary ? (
          band.button ? (
            <Button href={primary.href} variant={dark ? 'inverse' : 'secondary'} className={styles.primary}>
              <span>
                <Typeset text={primary.label} />
              </span>
            </Button>
          ) : (
            <Link href={primary.href} className={styles.textLink}>
              <Typeset text={primary.label} />
            </Link>
          )
        ) : null}
        {secondary ? (
          <Link href={secondary.href} className={styles.textLink}>
            <Typeset text={secondary.label} />
          </Link>
        ) : null}
      </div>
    ) : null
  const title = (
    <h2 id={id} className={styles.wordsTitle}>
      <Typeset text={heading} />
    </h2>
  )
  const paragraph = text ? (
    <p className={styles.wordsText}>
      <Typeset text={text} />
    </p>
  ) : null

  const inner =
    photo && image ? (
      <div className={[styles.wordsPictured, above ? styles.wordsAbove : place === 'right' ? styles.wordsRight : null].filter(Boolean).join(' ')}>
        <figure className={styles.wordsFigure}>
          <div className={styles.wordsFrame}>
            <Image
              src={image.src}
              width={image.width}
              height={image.height}
              alt={photo.alt}
              sizes={coverSizes(sizes, image, above ? [5 / 2, 5 / 2, 3 / 2] : [3 / 2, 3 / 2, 4 / 5])}
              className={styles.wordsImage}
              style={photo.position ? { objectPosition: photo.position } : undefined}
            />
          </div>
          {credit ? <figcaption className={styles.wordsCredit}>{credit}</figcaption> : null}
        </figure>
        <div className={styles.wordsBody}>
          {title}
          {paragraph || actions ? (
            <div className={styles.wordsRest}>
              {paragraph}
              {actions}
            </div>
          ) : null}
        </div>
      </div>
    ) : (
      <div className={styles.wordsAlone}>
        {title}
        {paragraph || actions ? (
          <div className={styles.wordsRest}>
            {paragraph}
            {actions}
          </div>
        ) : null}
      </div>
    )

  return dark ? (
    <section aria-labelledby={id} className={`inverse ${styles.dark}`}>
      <div className="page-width">{inner}</div>
    </section>
  ) : (
    <section aria-labelledby={id} className={`page-width ${styles.section}`}>
      {inner}
    </section>
  )
}

/** Row of products: a heading, a line and a link over the cards, no row ever part empty (itemsRowForm). */
export async function ItemsSection({ row, id, low }: { row: ItemsRow; id: string; low: LowStock }) {
  const { heading, text, link, products } = row
  const stock = await getCardStock(products.map((p) => p.id))
  const form = itemsRowForm(products.length)
  return (
    <section
      aria-labelledby={id}
      className={['page-width', styles.section, form.short ? `${styles.newShort} ${styles.newBeside}` : null].filter(Boolean).join(' ')}
      style={form.short ? ({ '--new-count': products.length, '--new-head': 3 - products.length } as CSSProperties) : undefined}
    >
      <div className={styles.sectionHead}>
        <div className={styles.itemsHead}>
          <h2 id={id} className={styles.h2}>
            <Typeset text={heading} />
          </h2>
          {text ? (
            <p className={styles.itemsText}>
              <Typeset text={text} />
            </p>
          ) : null}
        </div>
        {link ? (
          <Link href={link.href} className={styles.textLink}>
            <Typeset text={link.label} />
          </Link>
        ) : null}
      </div>
      <ProductGrid
        columns={form.columns}
        label={heading}
        className={[styles.newCards, form.phone < products.length ? styles.phoneFull : null, form.tablet < products.length ? styles.tabletFull : null].filter(Boolean).join(' ')}
      >
        {products.map((product) => (
          <ProductCard key={product.id} product={product} stockLine={stock[product.id] ? stockLine(stock[product.id]!, low) : null} sizes={cardImageSizes(form.columns)} />
        ))}
      </ProductGrid>
    </section>
  )
}

/**
 * The featured fabric's swatch: the catalogue's picture of the fabric, square, with what it shows, and
 * under it its caption (swatchCaption: a generated swatch says it is an illustration).
 */
function FabricSwatch({ fabric, caption }: { fabric: { name: string; swatchImage: string; swatchWidth?: number | null; swatchHeight?: number | null; swatchAlt?: string | null }; caption: string | null }) {
  const image = editorialImage({ src: fabric.swatchImage, width: fabric.swatchWidth, height: fabric.swatchHeight })
  const sizes = '(min-width: 1440px) 520px, (min-width: 768px) 38vw, 92vw'
  return (
    <figure className={styles.fabricFigure}>
      <div className={styles.fabricSwatch}>
        <Image src={image.src} width={image.width} height={image.height} alt={swatchAlt(fabric)} sizes={coverSizes(sizes, image, 1)} className={styles.fabricImage} />
      </div>
      {caption ? <figcaption className={styles.fabricCaption}>{caption}</figcaption> : null}
    </figure>
  )
}

/** From 768 px the photograph sits in a 520 px tall frame beside the index, cropped at the sides. */
const FEATURE_SIZES = '(min-width: 1440px) 470px, (min-width: 1080px) 33vw, (min-width: 768px) 45vw, 92vw'

/** The owner's photograph beside "Shop by category", with its caption, credit and link. */
function PhotoFeature({ picture }: { picture: Extract<CategoryPicture, { photo: unknown }> }) {
  const { photo, caption, link, credit } = picture
  const image = editorialImage(photo)
  return (
    <figure className={styles.feature}>
      <div className={styles.featureFrame}>
        <Image src={image.src} width={image.width} height={image.height} alt={photo.alt} sizes={coverSizes(FEATURE_SIZES, image, 0.6)} className={styles.featureImage} style={photo.position ? { objectPosition: photo.position } : undefined} />
      </div>
      {caption || credit || link ? (
        <figcaption className={styles.featureCaption}>
          {caption || credit ? (
            <span>
              {caption ? (
                <i className={styles.heroTitle}>
                  <Typeset text={caption} />
                </i>
              ) : null}{' '}
              {credit}
            </span>
          ) : null}
          {link ? (
            <Link href={link.href} className={styles.captionLink}>
              <Typeset text={link.label} />
            </Link>
          ) : null}
        </figcaption>
      ) : null}
    </figure>
  )
}

/** A product's photograph beside "Shop by category", with "Shop the Linen Shirt". */
function ProductFeature({ product, position }: { product: NonNullable<Awaited<ReturnType<typeof getProduct>>>; position?: string }) {
  const image = product.images.find((i) => i.role === 'main') ?? product.images[0]
  if (!image) return null
  return (
    <figure className={styles.feature}>
      <div className={styles.featureFrame}>
        <Image
          src={image.src}
          width={image.width}
          height={image.height}
          alt={image.alt}
          sizes={FEATURE_SIZES}
          className={styles.featureImage}
          style={position ? { objectPosition: position } : undefined}
        />
      </div>
      <figcaption className={styles.featureCaption}>
        {/* A generated flat-lay says it is an illustration (STITCHFORD.md §2.7). */}
        <span>
          <i className={styles.heroTitle}>
            <Typeset text={`${nameWithFabric(product.name, product.fabricLine)}.`} />
          </i>
          {isIllustration(image.src) ? <> {ILLUSTRATION_NOTE}</> : null}
        </span>
        <Link href={`/products/${product.slug}`} className={styles.captionLink}>
          <Typeset text={`Shop ${inSentence(product.name)}`} />
        </Link>
      </figcaption>
    </figure>
  )
}
