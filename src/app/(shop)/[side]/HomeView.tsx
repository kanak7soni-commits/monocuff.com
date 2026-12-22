import type { CSSProperties } from 'react'
import Image, { getImageProps } from 'next/image'
import Link from 'next/link'
import { coverSizes, editorialImage } from '@/lib/images'
import { stockLine } from '@/lib/product-display'
import type { HomeDocument } from '@/lib/site/content'
import { heroModelLine, NEW_IN_SHOWN, splitHeadline } from '@/lib/site/home'
import type { SiteSettings } from '@/lib/site/settings'
import { scopeOf, type ShopScope } from '@/lib/sides'
import { siteJsonLd } from '@/lib/structured-data'
import { getProduct, listProducts, type ProductCardData } from '@/server/catalog'
import { countNewArrivals, getCardStock, getLookPieces } from '@/server/editorial'
import { homePicks, photographCredit } from '@/server/site/home'
import type { Side } from '@/theme/store'
import { Button } from '@/ui/Button'
import { ChalkUnderline } from '@/ui/ChalkUnderline'
import { JsonLd } from '@/ui/JsonLd'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { ShopTheLook } from '@/ui/ShopTheLook'
import { inSentence, pieceList } from '@/ui/ShopTheLook/words'
import { Typeset } from '@/ui/Typeset'
import { WovenLabel } from '@/ui/WovenLabel'
import { CategoriesSection, FabricSection, ItemsSection, JournalSection, MakingSection, ServicesSection, WordsSection } from './HomeSections'
import styles from './home.module.css'

/*
 * The home page (the brand's mocks, design/brand/mock-desktop.png and mock-phone.png, with
 * DESIGN.md §7), shared by the shop's page and the staff preview of a draft
 * (/admin/preview/home/men). First the photograph beside the headline, with the label above it, the
 * paragraph and links, and New in beside them from 1080 px (below them before); then the sections in
 * the owner's order (./HomeSections.tsx). The words, pictures, picks and order are one document
 * (Site, Home page: home.men), facts filled in; everything else is catalogue content: categories and
 * their counts, new arrivals, the fabric's swatch and words, the prices. Every read is cached, so the
 * shop's page is prerendered with the static shell. The viewer's own state (wishlist hearts, the bag)
 * is filled in by the shop frame.
 *
 * Bands follow how much they hold (spec/SIDES.md §5): New in with fewer than three, the journal's
 * lead across the band when no row is left beside it, the look with pieces left out, the stand-ins
 * of §5.4 for a pick that is no longer shown, and no featured fabric while no fabric has a product on
 * sale. Stitchford has no gifting season, no atelier and no fittings, alterations or repairs
 * (STITCHFORD.md §8): no band offers them.
 */

const items = (n: number) => (n === 1 ? '1 item' : `${n} items`)

export interface HomeViewProps {
  side: Side
  /** The home document (published, or the draft in the preview), facts filled in. */
  home: HomeDocument
  /** The store's settings now, facts filled in. */
  settings: SiteSettings
}

export async function HomeView({ side, home, settings }: HomeViewProps) {
  const scope = scopeOf(settings.sides)
  const picks = await homePicks(side, home, scope)

  // Every catalogue read takes the page's scope: the live one on the shop, the proposed one in the
  // office's preview of a side turned off or on (spec/SIDES.md §20.8).
  const [newShown, lookPieces, lead, heroCredit] = await Promise.all([
    home.newIn?.shown === false ? [] : listProducts({ side, isNew: true, limit: NEW_IN_SHOWN }, scope),
    getLookPieces(picks.look, scope),
    picks.look[0] ? getProduct(picks.look[0], scope) : null,
    // "Photograph by …": the library's credit for an uploaded photograph, the photographer's for a built-in one.
    photographCredit(home.hero.src, settings.store.name),
  ])
  const heroCaption = [heroModelLine(lead?.details.model), heroCredit].filter(Boolean).join(' ')

  return (
    <div className={styles.home}>
      <JsonLd data={siteJsonLd(settings)} />

      {/* ───────── The picture, the headline and New in ───────── */}
      <section aria-labelledby="home-title" className={newShown.length ? `page-width ${styles.hero}` : `page-width ${styles.hero} ${styles.heroAlone}`}>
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

        {newShown.length ? <NewIn side={side} shown={newShown} season={settings.store.season} scope={scope} /> : null}
      </section>

      {/* ───────── The sections, in the owner's order ───────── */}
      {picks.sections.map((section, index) => {
        switch (section.type) {
          case 'categories':
            return <CategoriesSection key={section.type} side={side} picked={picks.feature} scope={scope} />
          case 'fabric':
            return <FabricSection key={section.type} chosen={home.fabric} storeName={settings.store.name} scope={scope} />
          case 'making':
            return <MakingSection key={section.type} home={home} />
          case 'services':
            return <ServicesSection key={section.type} home={home} settings={settings} />
          case 'journal':
            return <JournalSection key={section.type} side={side} journal={picks.journal} scope={scope} />
          case 'words':
            return <WordsSection key={index} id={`home-section-${index + 1}`} band={section} />
          case 'items':
            return <ItemsSection key={index} id={`home-section-${index + 1}`} row={section} />
        }
      })}
    </div>
  )
}

/** New in: the newest products beside the headline, with the link to every one. */
async function NewIn({ side, shown: newShown, season, scope }: { side: Side; shown: ProductCardData[]; season: string; scope: ShopScope }) {
  // A single new arrival is shown beside a second photograph of it, so the row reads as a feature.
  const [newCount, stock, newFeature] = await Promise.all([
    countNewArrivals(side, scope),
    getCardStock(newShown.map((p) => p.id)),
    newShown.length === 1 ? getProduct(newShown[0]!.slug, scope) : null,
  ])
  const featureImage = newFeature?.images.find((i) => i.role === 'gallery' || i.role === 'alternate') ?? null
  const newHeadSpan = featureImage ? 1 : NEW_IN_SHOWN - newShown.length
  const cardColumns = { phone: 2, tablet: 3, desktop: 3 } as const
  return (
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
            New for {season}: {pieceList(newShown.map((p) => inSentence(p.name)))}.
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
            stockLine={stock[product.id] ? stockLine(stock[product.id]!) : null}
            // In the hero's second column from 1080 px: a third of it.
            sizes="(min-width: 1440px) 230px, (min-width: 1080px) 16vw, (min-width: 768px) 30vw, 46vw"
          />
        ))}
      </ProductGrid>
    </section>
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
