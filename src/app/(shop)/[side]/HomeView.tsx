import type { CSSProperties } from 'react'
import Image, { getImageProps } from 'next/image'
import Link from 'next/link'
import { MAKING_BAND, servicesWith } from '@/content/campaign'
import { coverSizes, editorialImage, ILLUSTRATION_NOTE, isIllustration } from '@/lib/images'
import { nameInSentence } from '@/lib/listing'
import { lowStockOf, stockLine } from '@/lib/product-display'
import { swatchAlt, swatchCaption } from '@/lib/site/catalogue'
import type { HomeBandsDocument, HomeDocument } from '@/lib/site/content'
import { factValues } from '@/lib/site/facts'
import { fabricStoryFor, heroModelLine, NEW_IN_SHOWN, splitHeadline } from '@/lib/site/home'
import { derivedSettings, type SiteSettings } from '@/lib/site/settings'
import { scopeOf } from '@/lib/sides'
import { siteJsonLd } from '@/lib/structured-data'
import { getCategories, getFabrics, getProduct, listProducts, type ProductCardData } from '@/server/catalog'
import { countNewArrivals, getCardStock, getLookPieces } from '@/server/editorial'
import { homePicks, photographCredit } from '@/server/site/home'
import type { Side } from '@/theme/store'
import { Button } from '@/ui/Button'
import { ChalkUnderline } from '@/ui/ChalkUnderline'
import { Icon } from '@/ui/Icon'
import { JsonLd } from '@/ui/JsonLd'
import { LayPlan } from '@/ui/LayPlan'
import { PatternPaper } from '@/ui/PatternPaper'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { ShopTheLook } from '@/ui/ShopTheLook'
import { inSentence, pieceList } from '@/ui/ShopTheLook/words'
import { StoryCard } from '@/ui/StoryCard'
import { Typeset } from '@/ui/Typeset'
import { WovenLabel } from '@/ui/WovenLabel'
import styles from './home.module.css'

/*
 * The home page (the brand's mocks, design/brand/mock-desktop.png and mock-phone.png, with
 * DESIGN.md §7), shared by the shop's page and the staff preview of a draft
 * (/admin/preview/home/[side]). In order: the photograph beside the headline, with the label above it,
 * the paragraph and links, and New in beside them from 1080 px (below them before); Shop by category;
 * the featured fabric; the quality band; the services band (delivery, returns and size assistance);
 * and the journal's guides. The words, pictures and picks are the home documents (Site, Home pages: home.men,
 * home.bands), facts filled in; everything else is catalogue content: categories and their counts,
 * new arrivals, the fabric's swatch and words, the prices. Every read is cached, so the shop's page is
 * prerendered with the static shell. The viewer's own state (wishlist hearts, the bag) is filled in
 * by the shop frame.
 *
 * Bands follow how much they hold (spec/SIDES.md §5): New in with fewer than three, the journal's
 * lead across the band when no row is left beside it, the look with pieces left out, the stand-ins
 * of §5.4 for a pick that is no longer shown, and no featured fabric while no fabric has a product on
 * sale. Stitchford has no gifting season, no atelier and no fittings, alterations or repairs
 * (STITCHFORD.md §8): no band offers them. The quality band's marker paper carries the lay plan of a
 * shirt's pieces (src/ui/LayPlan).
 */

const items = (n: number) => (n === 1 ? '1 item' : `${n} items`)

export interface HomeViewProps {
  side: Side
  /** The side's home document (published, or the draft in the preview), facts filled in. */
  home: HomeDocument
  /** The bands both pages share (published, or the draft), facts filled in. */
  bands: HomeBandsDocument
  /** The store's settings now, facts filled in. */
  settings: SiteSettings
}

export async function HomeView({ side, home, bands, settings }: HomeViewProps) {
  const scope = scopeOf(settings.sides)
  const { whatsappHref } = derivedSettings(settings)
  const picks = await homePicks(side, home, scope)

  // Every catalogue read takes the page's scope: the live one on the shop, the proposed one in the
  // office's preview of a side turned off or on (spec/SIDES.md §20.8).
  const [categories, newShown, newCount, fabrics, lookPieces, lead, feature, heroCredit] = await Promise.all([
    getCategories(side, scope),
    listProducts({ side, isNew: true, limit: NEW_IN_SHOWN }, scope),
    countNewArrivals(side, scope),
    getFabrics(scope),
    getLookPieces(picks.look, scope),
    picks.look[0] ? getProduct(picks.look[0], scope) : null,
    picks.feature ? getProduct(picks.feature.slug, scope) : null,
    // "Photograph by …": the library's credit for an uploaded photograph, the photographer's for a built-in one.
    photographCredit(home.hero.src, settings.store.name),
  ])
  // A single new arrival is shown beside a second photograph of it, so the row reads as a feature.
  const [stock, newFeature] = await Promise.all([
    getCardStock(newShown.map((p) => p.id)),
    newShown.length === 1 ? getProduct(newShown[0]!.slug, scope) : null,
  ])
  const featureImage = newFeature?.images.find((i) => i.role === 'gallery' || i.role === 'alternate') ?? null
  const newHeadSpan = featureImage ? 1 : NEW_IN_SHOWN - newShown.length
  const low = lowStockOf(settings.policies)
  const lineFor = (p: ProductCardData) => (stock[p.id] ? stockLine(stock[p.id]!, low) : null)

  const shownCategories = categories.filter((c) => c.count > 0)
  const fabric = fabricStoryFor(home.fabric, fabrics)
  const fabricCaption = fabric ? swatchCaption(fabric, await photographCredit(fabric.swatchImage, settings.store.name)) : null
  // A bands value stored before a part or row was editable reads as the starting words.
  const starting = servicesWith(factValues(settings))
  const services = bands.services ?? starting
  const rows = [
    { key: 'delivery', href: '/help/delivery', ...services.delivery },
    { key: 'returns', href: '/help/returns', ...(services.returns ?? starting.returns) },
  ]
  const making = bands.making ?? MAKING_BAND

  const heroCaption = [heroModelLine(lead?.details.model), heroCredit].filter(Boolean).join(' ')
  const { lead: leadStory, rows: moreStories } = picks.journal
  // One-side shops name no side above a story: its category, as on the journal (spec/SIDES.md §5).
  const storyKicker = (story: { category: string }) => (scope.only ? story.category : undefined)
  const cardColumns = { phone: 2, tablet: 3, desktop: 3 } as const

  return (
    <div className={styles.home}>
      <JsonLd data={siteJsonLd(settings)} />

      {/* ───────── The picture, the headline and New in ───────── */}
      <section aria-labelledby="home-title" className={`page-width ${styles.hero}`}>
        <figure className={styles.heroFigure}>
          <HeroPicture home={home} />
          <figcaption className={styles.heroCaption}>
            <span>
              <i className={styles.heroTitle}>
                <Typeset text={home.heroTitle} />
              </i> {heroCaption}
            </span>
            {lookPieces.length > 1 ? (
              <ShopTheLook
                pieces={lookPieces}
                title="Shop the look"
                label={`Shop the look (${items(lookPieces.length)})`}
                fallbackHref={lookPieces[0]!.href}
                className={styles.captionLink}
              />
            ) : lookPieces[0] ? (
              <Link href={lookPieces[0].href} className={styles.captionLink}>
                Shop {inSentence(lookPieces[0].name)}
              </Link>
            ) : null}
          </figcaption>
        </figure>

        <div className={styles.heroText}>
          <WovenLabel>{home.label ?? settings.store.season}</WovenLabel>
          <h1 id="home-title" className={styles.display}>
            <Headline text={home.headline.text} chalk={home.headline.chalk} />
          </h1>
          <p className={styles.introParagraph}>
            <Typeset text={picks.intro} />
          </p>
          <div className={styles.introActions}>
            <Button href={picks.primary.href} variant="secondary" className={styles.primary}>
              {picks.primary.label}
            </Button>
            {picks.secondary ? (
              <Link href={picks.secondary.href} className={styles.textLink}>
                {picks.secondary.label}
              </Link>
            ) : null}
          </div>
        </div>

        {newShown.length ? (
          <section
            aria-labelledby="home-new"
            className={[
              styles.newIn,
              newShown.length < NEW_IN_SHOWN ? styles.newShort : null,
              newShown.length < NEW_IN_SHOWN && !featureImage ? styles.newBeside : null,
              featureImage ? styles.newOne : null,
              // An odd number on phones: the last is left to "Shop all new arrivals", so the rows of two stay full.
              newShown.length > 1 && newShown.length % 2 ? styles.newOdd : null,
            ]
              .filter(Boolean)
              .join(' ')}
            style={{ '--new-count': newShown.length, '--new-head': newHeadSpan } as CSSProperties}
          >
            <div className={styles.sectionHead}>
              <h2 id="home-new" className={styles.h2}>
                New in
              </h2>
              {newShown.length < NEW_IN_SHOWN ? (
                <p className={styles.newNote}>
                  New for {settings.store.season}: {pieceList(newShown.map((p) => inSentence(p.name)))}.
                </p>
              ) : null}
              <Link href={`/${side}/new-in`} className={styles.textLink}>
                Shop all new arrivals ({newCount})
              </Link>
            </div>
            {featureImage && newFeature ? (
              <Link href={`/products/${newFeature.slug}`} className={styles.newFeature} tabIndex={-1} aria-hidden="true">
                <Image
                  src={featureImage.src}
                  width={featureImage.width}
                  height={featureImage.height}
                  alt=""
                  sizes="(min-width: 1440px) 480px, (min-width: 1080px) 33vw, (min-width: 768px) 62vw, 46vw"
                  className={styles.newFeatureImage}
                />
              </Link>
            ) : null}
            <ProductGrid columns={cardColumns} label="New in" className={styles.newCards}>
              {newShown.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  stockLine={lineFor(product)}
                  // In the hero's second column from 1080 px: a third of it.
                  sizes="(min-width: 1440px) 230px, (min-width: 1080px) 16vw, (min-width: 768px) 30vw, 46vw"
                />
              ))}
            </ProductGrid>
          </section>
        ) : null}
      </section>

      {/* ───────── Shop by category ───────── */}
      <section aria-labelledby="home-categories" className={`page-width ${styles.section}`}>
        <h2 id="home-categories" className={`${styles.h2} ${styles.categoriesTitle}`}>
          Shop by category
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
                    {items(c.count)}
                    <Icon name="chevron-right" size={16} className={styles.chevron} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {feature ? <CategoryFeature product={feature} position={picks.feature?.position} /> : null}
        </div>
      </section>

      {/* ───────── The featured fabric ───────── */}
      {fabric ? (
        <section aria-labelledby="home-fabric" className={`page-width ${styles.section} ${styles.fabricStory}`}>
          <FabricSwatch fabric={fabric} caption={fabricCaption} />
          <div className={styles.fabricWords}>
            <p className={styles.eyebrow}>Featured fabric</p>
            <h2 id="home-fabric" className={styles.h2}>
              <Typeset text={fabric.name} />
            </h2>
            <p className={styles.fabricText}>
              <Typeset text={fabric.description} />
            </p>
            <dl className={styles.fabricFacts}>
              <div>
                <dt>Origin</dt>
                <dd>{fabric.origin}</dd>
              </div>
              {fabric.weight ? (
                <div>
                  <dt>Weight</dt>
                  <dd>{fabric.weight}</dd>
                </div>
              ) : null}
              {fabric.usedFor ? (
                <div>
                  <dt>Used for</dt>
                  <dd>{fabric.usedFor}</dd>
                </div>
              ) : null}
            </dl>
            <p className={styles.fabricLinks}>
              <Link href={`/fabrics/${fabric.slug}`} className={styles.textLink}>
                Shop {nameInSentence(fabric.name)} ({fabric.count})
              </Link>
              <Link href="/fabrics" className={styles.textLink}>
                All fabrics ({fabrics.length})
              </Link>
            </p>
          </div>
        </section>
      ) : null}

      {/* ───────── The quality band (DESIGN.md §7) ───────── */}
      <section aria-labelledby="home-making" className={`inverse ${styles.making}`}>
        <div className={`page-width ${styles.makingInner}`}>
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
          {/* The band's drawing goes on this marker paper once it is drawn (DESIGN.md §7); never text on it. */}
          <PatternPaper className={styles.makingPaper}>
            <LayPlan />
          </PatternPaper>
        </div>
      </section>

      {/* ───────── The services band: delivery, returns and size assistance ───────── */}
      <section aria-labelledby="home-services" className={`page-width ${styles.section} ${styles.services}`}>
        <h2 id="home-services" className={styles.h2}>
          <Typeset text={services.title} />
        </h2>
        <ul className={styles.servicesList}>
          {rows.map((row) => (
            <li key={row.key}>
              <Link href={row.href} className={styles.serviceRow}>
                <span className={styles.serviceText}>
                  <span className={styles.serviceName}>
                    <Typeset text={row.name} />
                  </span>
                  <span className={styles.serviceDetail}>
                    <Typeset text={row.text} />
                  </span>
                </span>
                <Icon name="chevron-right" size={16} className={styles.serviceChevron} />
              </Link>
            </li>
          ))}
          <li className={styles.serviceHelp}>
            <span className={styles.serviceText}>
              <span className={styles.serviceName}>Size assistance</span>
              <span className={styles.serviceDetail}>
                <Typeset text={services.sentence} />
              </span>
            </span>
            <a href={whatsappHref} className={styles.textLink}>
              {services.whatsappLink}
            </a>
          </li>
        </ul>
      </section>

      {/* ───────── From the journal ───────── */}
      {leadStory ? (
        <section aria-labelledby="home-journal" className={`page-width ${styles.section}`}>
          <div className={styles.sectionHead}>
            <h2 id="home-journal" className={styles.h2}>
              From the journal
            </h2>
            <Link href="/journal" className={styles.textLink}>
              All stories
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
      ) : null}
    </div>
  )
}

/** The headline, with the running stitch under its underlined word (the first place it stands whole). */
function Headline({ text, chalk }: { text: string; chalk: string }) {
  const parts = splitHeadline(text, chalk)
  if (!parts) return <Typeset text={text} />
  return (
    <>
      <Typeset text={parts.before} />
      <ChalkUnderline>
        <Typeset text={parts.word} />
      </ChalkUnderline>
      <Typeset text={parts.after} />
    </>
  )
}

/** The phone's frame for the picture (home.module.css): a little taller than it is wide (design/brand/imagery.md). */
const PHONE_HERO_FRAME = 1 / 1.08

/**
 * The picture beside the headline: a 4 : 5 frame from 768 px, in the first column, and, on phones, a
 * nearly square crop across the page under the header (art direction with <picture>). Only the frame
 * that fits is fetched. A portrait picture in the phone's frame is cropped top or bottom, so it is
 * fetched wide enough for the part that shows to stay sharp. A drawing (SVG) is served as it is, with
 * no set of widths, so its address stands for the set.
 */
function HeroPicture({ home }: { home: HomeDocument }) {
  const wide = editorialImage(home.hero)
  const tall = editorialImage(home.phoneHero)
  const common = { alt: home.hero.alt, quality: 75 }
  const wideSizes = '(min-width: 1440px) 562px, (min-width: 768px) 40vw, 100vw'
  const {
    props: { srcSet: wideSet },
  } = getImageProps({ ...common, sizes: wideSizes, src: wide.src, width: wide.width, height: wide.height })
  const {
    props: { srcSet: tallSet, ...img },
  } = getImageProps({ ...common, sizes: '100vw', src: tall.src, width: tall.width, height: tall.height })
  return (
    <picture className={styles.heroPicture}>
      <source media="(min-width: 768px)" srcSet={wideSet ?? wide.src} sizes={coverSizes(wideSizes, wide, 4 / 5)} />
      {/* eslint-disable-next-line jsx-a11y/alt-text -- art direction from getImageProps; the alt is in the props */}
      <img
        {...img}
        srcSet={tallSet}
        sizes={coverSizes('100vw', tall, PHONE_HERO_FRAME)}
        loading="eager"
        fetchPriority="high"
        className={styles.heroImage}
        style={
          {
            '--hero-position': home.hero.position ?? '50% 50%',
            '--hero-position-phone': home.phoneHero.position ?? '50% 50%',
          } as CSSProperties
        }
      />
    </picture>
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

/** The photograph beside "Shop by category", with "Shop the Linen Shirt". */
function CategoryFeature({ product, position }: { product: NonNullable<Awaited<ReturnType<typeof getProduct>>>; position?: string }) {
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
          // From 768 px the photograph sits in a 520 px tall frame beside the index, cropped at the sides.
          sizes="(min-width: 1440px) 470px, (min-width: 1080px) 33vw, (min-width: 768px) 45vw, 92vw"
          className={styles.featureImage}
          style={position ? { objectPosition: position } : undefined}
        />
      </div>
      <figcaption className={styles.featureCaption}>
        {/* A generated flat-lay says it is an illustration (STITCHFORD.md §2.7). */}
        <span>
          <i className={styles.heroTitle}>
            {product.name} {product.fabricLine}.
          </i>
          {isIllustration(image.src) ? <> {ILLUSTRATION_NOTE}</> : null}
        </span>
        <Link href={`/products/${product.slug}`} className={styles.captionLink}>
          Shop {inSentence(product.name)}
        </Link>
      </figcaption>
    </figure>
  )
}
