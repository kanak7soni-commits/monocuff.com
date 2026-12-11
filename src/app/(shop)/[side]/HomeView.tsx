import type { CSSProperties } from 'react'
import Image, { getImageProps } from 'next/image'
import Link from 'next/link'
import { firstSentence, servicesWith } from '@/content/campaign'
import { coverSizes, editorialImage, ILLUSTRATION_NOTE, isIllustration } from '@/lib/images'
import { formatINR, type Paise } from '@/lib/money'
import { cardImageSizes, stockLine } from '@/lib/product-display'
import type { HomeBandsDocument, HomeDocument } from '@/lib/site/content'
import { factValues } from '@/lib/site/facts'
import { FABRICS_NOTE, fabricsForm, giftKicker, giftsForm, heroModelLine, splitHeadline } from '@/lib/site/home'
import { derivedSettings, type SiteSettings } from '@/lib/site/settings'
import { scopeOf, type ShopScope } from '@/lib/sides'
import { siteJsonLd } from '@/lib/structured-data'
import { getCategories, getFabrics, getProduct, listProducts, type ProductCardData } from '@/server/catalog'
import { countNewArrivals, getCardStock, getLookPieces } from '@/server/editorial'
import { homePicks, photographCredit } from '@/server/site/home'
import type { Side } from '@/theme/store'
import { Button } from '@/ui/Button'
import { ChalkUnderline } from '@/ui/ChalkUnderline'
import { InlineText } from '@/ui/ContentPage/Blocks'
import { FabricCard } from '@/ui/FabricCard'
import { Icon } from '@/ui/Icon'
import { JsonLd } from '@/ui/JsonLd'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Selvedge } from '@/ui/Selvedge'
import { ShopTheLook } from '@/ui/ShopTheLook'
import { inSentence, pieceList } from '@/ui/ShopTheLook/words'
import { StoryCard } from '@/ui/StoryCard'
import { Wordmark } from '@/ui/Wordmark'
import { WovenLabel } from '@/ui/WovenLabel'
import styles from './home.module.css'

/*
 * The Women and Men home pages (Home and MHome boards), shared by the shop's page and the staff
 * preview of a draft (/admin/preview/home/[side]). The words, photographs and picks are the home
 * documents (Site, Home pages: home.women, home.men, home.bands), facts filled in; everything else
 * is catalogue content: categories and their counts, new arrivals, the fabrics, the prices. Every
 * read is cached, so the shop's page is prerendered with the static shell. The viewer's own state
 * (wishlist hearts, the bag) is filled in by the shop frame.
 *
 * Bands follow how much they hold (spec/SIDES.md §5): the gifts in their two, one and none forms,
 * Shop by fabric beside its heading with one to three swatches, the journal's lead across the band
 * when no row is left beside it, the look with pieces left out, and the stand-ins of §5.4 for a
 * pick that is no longer shown.
 */

const items = (n: number) => (n === 1 ? '1 item' : `${n} items`)

/** Our services' rows and the fixed page each opens; the words are the bands document's. */
const SERVICE_ROWS = [
  { key: 'delivery', href: '/help/delivery' },
  { key: 'alterations', href: '/services/fittings#alterations' },
  { key: 'repairs', href: '/services/fittings#repairs' },
] as const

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
  const { policies } = settings
  const { whatsappHref } = derivedSettings(settings)
  const picks = await homePicks(side, home, scope)
  const giftsOn = bands.gifting.on !== false

  // Every catalogue read takes the page's scope: the live one on the shop, the proposed one in the
  // office's preview of a side turned off or on (spec/SIDES.md §20.8).
  const [categories, newShown, newCount, fabrics, lookPieces, lead, feature, gifts, heroCredit, atelierCredit] = await Promise.all([
    getCategories(side, scope),
    listProducts({ side, isNew: true, limit: 4 }, scope),
    countNewArrivals(side, scope),
    getFabrics(scope),
    getLookPieces(picks.look, scope),
    picks.look[0] ? getProduct(picks.look[0], scope) : null,
    picks.feature ? getProduct(picks.feature.slug, scope) : null,
    giftsOn && picks.gifts.length ? listProducts({ slugs: picks.gifts, limit: picks.gifts.length }, scope) : ([] as ProductCardData[]),
    // "Photograph by …": the library's credit for an uploaded photograph, the photographer's for a built-in one.
    photographCredit(home.hero.src, settings.store.name),
    photographCredit(bands.atelier.image.src, settings.store.name),
  ])
  // A single new arrival is shown beside a second photograph of it, so the row reads as a feature.
  const [stock, newFeature] = await Promise.all([
    getCardStock([...newShown, ...gifts].map((p) => p.id)),
    newShown.length === 1 ? getProduct(newShown[0]!.slug, scope) : null,
  ])
  const featureImage = newFeature?.images.find((i) => i.role === 'gallery') ?? null
  const newHeadSpan = featureImage ? 1 : 4 - newShown.length
  const lineFor = (p: ProductCardData) => (stock[p.id] ? stockLine(stock[p.id]!) : null)

  const shownCategories = categories.filter((c) => c.count > 0)
  const shownFabrics = fabrics.filter((f) => f.count > 0)
  const fabricForm = fabricsForm(shownFabrics.length)
  const giftForm = giftsForm(gifts.length)
  const giftFrom = Math.min(policies.giftCardFrom, ...gifts.map((g) => g.price)) as Paise
  const giftLine = bands.gifting.line ?? firstSentence(settings.announcement.text)
  // A bands value stored before Our services was editable reads as the starting words.
  const services = bands.services ?? servicesWith(factValues(settings))

  const heroCaption = [heroModelLine(lead?.details.model), heroCredit].filter(Boolean).join(' ')
  const { lead: leadStory, rows: moreStories } = picks.journal
  // One-side shops name no side above a story: its category, as on the journal (spec/SIDES.md §5).
  const storyKicker = (story: { category: string }) => (scope.only ? story.category : undefined)

  // The category index, shown once: after "New in" on phones (MHome) and before it from 768 px (Home).
  const categoryIndex = (
    <ul className={styles.categoryList}>
      {shownCategories.map((c) => (
        <li key={c.slug}>
          <Link href={`/${side}/${c.slug}`} className={styles.categoryRow}>
            <span className={styles.categoryName}>{c.name}</span>
            <span className={styles.categoryMeta}>
              {items(c.count)}
              <Icon name="chevron-right" size={16} className={styles.chevron} />
            </span>
          </Link>
        </li>
      ))}
      {giftsOn ? (
        <li>
          <a href="#home-gifts" className={styles.categoryRow}>
            <span className={styles.categoryName}>{bands.gifting.categoryLabel}</span>
            <span className={styles.categoryMeta}>
              <span className="price">From {formatINR(giftFrom)}</span>
              <Icon name="chevron-right" size={16} className={styles.chevron} />
            </span>
          </a>
        </li>
      ) : null}
    </ul>
  )

  return (
    <div className={styles.home}>
      <JsonLd data={siteJsonLd(settings)} />

      {/* ───────── Campaign ───────── */}
      <section aria-labelledby="home-title" className={styles.campaign}>
        <figure className={styles.hero}>
          <HeroPicture home={home} />
          <figcaption className={`page-width ${styles.heroCaption}`}>
            <span>
              <i className={styles.heroTitle}>{home.heroTitle}</i> {heroCaption}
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

        <div className={`page-width ${styles.intro}`}>
          <div className={styles.headline}>
            <WovenLabel>{settings.store.season}</WovenLabel>
            <h1 id="home-title" className={styles.display}>
              <Headline text={home.headline.text} chalk={home.headline.chalk} />
            </h1>
          </div>
          <div className={styles.introText}>
            <p className={styles.introParagraph}>{picks.intro}</p>
            <div className={styles.introActions}>
              <Button href={picks.primary.href} className={styles.primary}>
                {picks.primary.label}
              </Button>
              {picks.secondary ? (
                <Link href={picks.secondary.href} className={styles.textLink}>
                  {picks.secondary.label}
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* ───────── Shop by category (from 768 px: first, beside the photograph, as on Home) ───────── */}
      <section aria-labelledby="home-categories" className={`page-width ${styles.section} ${styles.categoriesWide}`}>
        <h2 id="home-categories" className={`${styles.h2} ${styles.categoriesTitle}`}>
          Shop by category
        </h2>
        <div
          className={feature ? styles.categories : `${styles.categories} ${styles.categoriesAlone}`}
          style={{ '--category-rows': shownCategories.length + (giftsOn ? 1 : 0) } as CSSProperties}
        >
          {categoryIndex}
          {feature ? <CategoryFeature product={feature} position={picks.feature?.position} /> : null}
        </div>
      </section>

      {/* ───────── New in ───────── */}
      {newShown.length ? (
        <section
          aria-labelledby="home-new"
          className={[
            'page-width',
            styles.section,
            styles.newIn,
            newShown.length < 4 ? styles.newShort : null,
            newShown.length === 2 ? styles.newTwo : null,
            featureImage ? styles.newOne : null,
            // Three or five on phones: the last is left to "Shop all new arrivals", so the rows of two stay full.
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
            {newShown.length < 4 ? (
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
                sizes="(min-width: 1440px) 644px, (min-width: 1080px) 45vw, (min-width: 768px) 62vw, 46vw"
                className={styles.newFeatureImage}
              />
            </Link>
          ) : null}
          <ProductGrid columns={{ phone: 2, tablet: 3, desktop: 4 }} label="New in" className={styles.newCards}>
            {newShown.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                stockLine={lineFor(product)}
                sizes={cardImageSizes({ phone: 2, tablet: 3, desktop: 4 })}
              />
            ))}
          </ProductGrid>
        </section>
      ) : null}

      {/* ───────── Shop by category (phones: after New in, as on MHome) ───────── */}
      <section aria-labelledby="home-categories-phone" className={`page-width ${styles.section} ${styles.categoriesPhone}`}>
        <h2 id="home-categories-phone" className={`${styles.h2} ${styles.categoriesTitle}`}>
          Shop by category
        </h2>
        {categoryIndex}
      </section>

      {/* ───────── Gifts: the first two on sale, then the gift card (SIDES.md §5.1) ───────── */}
      {giftsOn ? (
        <section
          aria-labelledby="home-gifts-title"
          id="home-gifts"
          className={['page-width', styles.section, styles.gifts, giftForm === 'none' ? styles.giftsAlone : null].filter(Boolean).join(' ')}
        >
          <div className={styles.sectionHead}>
            <div className={styles.giftsHead}>
              <h2 id="home-gifts-title" className={styles.h2}>
                {bands.gifting.title}
              </h2>
              <p className={styles.giftsText}>
                <span>{giftLine}</span>
                <span className={styles.muted}>{bands.gifting.note}</span>
              </p>
            </div>
          </div>
          <ul role="list" className={[styles.giftGrid, giftForm === 'one' ? styles.giftsOne : null].filter(Boolean).join(' ')} aria-label={bands.gifting.title}>
            {gifts.map((product, index) => (
              <li key={product.id} className={index === 0 ? styles.giftWide : undefined}>
                <ProductCard
                  product={product}
                  kicker={giftKicker(product.side, scope)}
                  stockLine={lineFor(product)}
                  className={index === 0 ? styles.wideCard : undefined}
                  frameAspect={index === 0 ? 3 / 2 : undefined}
                  sizes={giftSizes(giftForm, index)}
                />
              </li>
            ))}
            <li className={giftForm === 'two' ? undefined : styles.giftCardWide}>
              <GiftCardTile from={policies.giftCardFrom as Paise} wordmark={settings.store.wordmark} scope={scope} />
            </li>
          </ul>
        </section>
      ) : null}

      {/* ───────── The atelier ───────── */}
      <section aria-labelledby="home-atelier" className={`inverse ${styles.atelier}`}>
        <Selvedge inverse />
        <div className={`page-width ${styles.atelierInner}`}>
          <figure className={styles.atelierFigure}>
            <AtelierImage image={bands.atelier.image} />
            <figcaption className={styles.atelierCaption}>
              {bands.atelier.caption} {atelierCredit}
            </figcaption>
          </figure>
          <div className={styles.atelierText}>
            <p className={styles.atelierKicker}>The atelier</p>
            <h2 id="home-atelier" className={styles.h2}>
              {bands.atelier.title}
            </h2>
            <p className={styles.atelierIntro}>{bands.atelier.intro}</p>
            <dl className={styles.atelierList}>
              {bands.atelier.details.map((d) => (
                <div key={d.term} className={styles.atelierRow}>
                  <dt>{d.term}</dt>
                  <dd>{d.text}</dd>
                </div>
              ))}
            </dl>
            <p className={styles.atelierServices}>
              <InlineText text={bands.atelier.services} />
            </p>
            <div className={styles.atelierActions}>
              <Button href="/about/atelier" variant="secondary" className={styles.atelierButton}>
                Inside the atelier
              </Button>
              <Link href="/services/fittings" className={styles.textLink}>
                Book a fitting
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ───────── Shop by fabric (SIDES.md §5.2) ───────── */}
      {shownFabrics.length ? (
        <section
          aria-labelledby="home-fabrics"
          className={[
            'page-width',
            styles.section,
            fabricForm === 'grid' ? null : styles.fabricsShort,
            fabricForm === 'one' ? styles.fabricsOne : null,
            shownFabrics.length === 3 ? styles.fabricsThree : null,
            // Four to six swatches share one row from 768 px; an odd number keeps to full rows on phones.
            fabricForm === 'grid' && shownFabrics.length <= 6 ? styles.fabricsRow : null,
            fabricForm === 'grid' && shownFabrics.length % 2 ? styles.fabricsOdd : null,
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ '--fabric-count': shownFabrics.length } as CSSProperties}
        >
          <div className={styles.sectionHead}>
            <h2 id="home-fabrics" className={styles.h2}>
              Shop by fabric
            </h2>
            {fabricForm === 'grid' ? null : <p className={styles.fabricsNote}>{FABRICS_NOTE}</p>}
            <Link href="/fabrics" className={styles.textLink}>
              All fabrics ({fabrics.length})
            </Link>
          </div>
          <ul role="list" className={styles.fabricGrid}>
            {shownFabrics.map((fabric) => (
              <li key={fabric.slug}>
                <FabricCard fabric={fabric} sizes={fabricSizes(shownFabrics.length, fabricForm)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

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

      {/* ───────── Services ───────── */}
      <section aria-labelledby="home-services" className={`page-width ${styles.services}`}>
        <h2 id="home-services" className={styles.servicesTitle}>
          {services.title}
        </h2>
        <div className={styles.servicesWide}>
          <p className={styles.servicesSentence}>{services.sentence}</p>
          <p className={styles.servicesLinks}>
            <Link href="/services/fittings">{services.fittingLink}</Link>
            <a href={whatsappHref}>{services.whatsappLink}</a>
          </p>
        </div>
        <ul className={styles.servicesList}>
          {SERVICE_ROWS.map(({ key, href }) => (
            <li key={key}>
              <Link href={href} className={styles.serviceRow}>
                <span className={styles.serviceText}>
                  <span className={styles.serviceName}>{services[key].name}</span>
                  <span className={styles.serviceDetail}>{services[key].text}</span>
                </span>
                <Icon name="chevron-right" size={16} />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

/** The gifts' image `sizes` in each form (SIDES.md §5.1): the frame each card fills. */
function giftSizes(form: ReturnType<typeof giftsForm>, index: number): string {
  if (form === 'two') {
    return index === 0 ? '(min-width: 1440px) 644px, (min-width: 1080px) 45vw, 92vw' : '(min-width: 1440px) 310px, (min-width: 1080px) 22vw, 46vw'
  }
  // One gift: half the row from 768 px, the full width before.
  return '(min-width: 1440px) 644px, (min-width: 768px) 45vw, 92vw'
}

/** The swatches' image `sizes`: as built for four or more (they share the row); one column of the three- or four-column grid otherwise (SIDES.md §5.2). */
function fabricSizes(count: number, form: ReturnType<typeof fabricsForm>): string {
  if (form === 'grid') {
    // Up to six swatches share the row from 768 px (more fill it as they fit), so their width
    // follows how many fabrics are shown.
    const columns = Math.min(Math.max(count, 1), 6)
    return [
      `(min-width: 1440px) ${Math.ceil((1312 - (columns - 1) * 24) / columns)}px`,
      `(min-width: 1080px) ${Math.ceil(91 / columns)}vw`,
      `(min-width: 768px) ${Math.ceil(91 / columns)}vw`,
      '46vw',
    ].join(', ')
  }
  return ['(min-width: 1440px) 310px', '(min-width: 1080px) 22vw', '(min-width: 768px) 30vw', '46vw'].join(', ')
}

/** The headline, with the tailor's chalk under its marked word (the first place it stands whole). */
function Headline({ text, chalk }: { text: string; chalk: string }) {
  const parts = splitHeadline(text, chalk)
  if (!parts) return <>{text}</>
  return (
    <>
      {parts.before}
      <ChalkUnderline>{parts.word}</ChalkUnderline>
      {parts.after}
    </>
  )
}

/** The phone hero's frame (home.module.css): 390 wide by 420 high. */
const PHONE_HERO_FRAME = 390 / 420

/**
 * The campaign photograph: the landscape frame from 768 px and, where the campaign has one, a
 * taller frame for phones (art direction with <picture>). Only the frame that fits is fetched.
 * A landscape photograph in the phone's taller frame is cropped at the sides, so it is fetched
 * wide enough for the part that shows to stay sharp.
 */
function HeroPicture({ home }: { home: HomeDocument }) {
  const wide = editorialImage(home.hero)
  const tall = editorialImage(home.phoneHero)
  const common = { alt: home.hero.alt, sizes: '100vw', quality: 75 }
  const {
    props: { srcSet: wideSet },
  } = getImageProps({ ...common, src: wide.src, width: wide.width, height: wide.height })
  const {
    props: { srcSet: tallSet, ...img },
  } = getImageProps({ ...common, src: tall.src, width: tall.width, height: tall.height })
  return (
    <picture className={styles.heroPicture}>
      <source media="(min-width: 768px)" srcSet={wideSet} sizes="100vw" />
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

/** The photograph beside "Shop by category", with "Shop the Ecru Trench". */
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
        {/* A generated flat-lay says it is an illustration (MONOCUFF.md §2.7). */}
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

function AtelierImage({ image }: { image: HomeBandsDocument['atelier']['image'] }) {
  const { src, width, height } = editorialImage(image)
  return (
    <Image
      src={src}
      width={width}
      height={height}
      alt={image.alt}
      // Beside the text once the band is wide enough for both (home.module.css), full width before.
      sizes="(min-width: 1440px) 680px, (min-width: 972px) 48vw, (min-width: 768px) 92vw, 100vw"
      className={styles.atelierImage}
      style={image.position ? ({ '--atelier-position': image.position } as CSSProperties) : undefined}
    />
  )
}

/** The gift card, drawn as the card itself: the dark ground, the wordmark and the inverse edge. */
function GiftCardTile({ from, wordmark, scope }: { from: Paise; wordmark: string; scope: ShopScope }) {
  return (
    <article className={styles.giftCard}>
      <div className={styles.giftCardMedia} aria-hidden="true">
        <span className={styles.giftCardFace}>
          <WovenLabel size="sm" className={styles.giftCardLabel}>
            Gift card
          </WovenLabel>
          <Wordmark wordmark={wordmark} className={styles.giftCardMark} />
          <Selvedge inverse className={styles.giftCardEdge} />
        </span>
      </div>
      <div className={styles.giftCardWords}>
        {/* Who it is for only told the sides apart: none while the shop sells one side (SIDES.md §5.1). */}
        {scope.only ? null : <span className={styles.giftCardKicker}>Women and men</span>}
        <h3 className={styles.giftCardName}>
          <Link href="/gift-cards" className={styles.giftCardLink}>
            Gift cards
          </Link>
        </h3>
        <span className={styles.giftCardFabric}>by email or in a gift box</span>
        <span className={`price ${styles.giftCardPrice}`}>From {formatINR(from)}</span>
      </div>
    </article>
  )
}
