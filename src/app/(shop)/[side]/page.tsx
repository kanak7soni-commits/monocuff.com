import type { Metadata } from 'next'
import type { CSSProperties } from 'react'
import Image, { getImageProps } from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { atelier, atelierWith, campaignsWith, gifting, photoCredit, type Campaign } from '@/content/campaign'
import { coverSizes, staticImage } from '@/lib/images'
import { pageMetadata } from '@/lib/metadata'
import { formatINR, type Paise } from '@/lib/money'
import { cardImageSizes, stockLine } from '@/lib/product-display'
import { heightLabel } from '@/lib/sizes'
import { derivedSettings } from '@/lib/site/settings'
import { siteJsonLd } from '@/lib/structured-data'
import { getCategories, getFabrics, getProduct, listProducts, type ProductCardData } from '@/server/catalog'
import { countNewArrivals, getCardStock, getLookPieces } from '@/server/editorial'
import { getFacts, getSettings, listStories } from '@/server/site'
import type { Side } from '@/theme/store'
import { Button } from '@/ui/Button'
import { ChalkUnderline } from '@/ui/ChalkUnderline'
import { FabricCard } from '@/ui/FabricCard'
import { Icon } from '@/ui/Icon'
import { JsonLd } from '@/ui/JsonLd'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Selvedge } from '@/ui/Selvedge'
import { ShopTheLook } from '@/ui/ShopTheLook'
import { inSentence, pieceList } from '@/ui/ShopTheLook/words'
import { StoryCard } from '@/ui/StoryCard'
import { WovenLabel } from '@/ui/WovenLabel'
import styles from './home.module.css'

/*
 * The Women and Men home pages (Home and MHome boards). Everything here is catalogue content,
 * cached and prerendered with the static shell: categories and their counts, new arrivals, the
 * fabrics, the look in the photograph and the gifts. The viewer's own state (wishlist hearts, the
 * bag) is filled in by the shop frame, so nothing on this page waits for the request.
 */

/**
 * The side is checked before anything streams so that an unknown first segment answers with a real
 * 404 status; that read of params blocks a navigation by design, so instant validation is off here.
 * Both real sides are prerendered, so navigations to them are served from the static shell anyway.
 * (`dynamicParams = false` is not allowed with Cache Components, so an unknown first segment such
 * as /kids reaches this page and is answered with notFound().)
 */
export const instant = false

export function generateStaticParams(): { side: Side }[] {
  return [{ side: 'women' }, { side: 'men' }]
}

function asSide(value: string): Side | null {
  return value === 'women' || value === 'men' ? value : null
}

const TITLES: Record<Side, string> = { women: 'Women’s clothing', men: 'Men’s clothing' }

export async function generateMetadata({ params }: { params: Promise<{ side: string }> }): Promise<Metadata> {
  const side = asSide((await params).side)
  if (!side) return {}
  const [facts, settings] = await Promise.all([getFacts(), getSettings()])
  const campaign = campaignsWith(facts)[side]
  const hero = staticImage(campaign.hero.src)
  return pageMetadata({
    title: TITLES[side],
    description: campaign.description,
    path: `/${side}`,
    image: { ...hero, alt: campaign.hero.alt },
    siteName: settings.store.name,
  })
}

/** "Women and men", "Men", "Women": who a gift is for. */
function forWhom(side: ProductCardData['side']): string {
  return side === 'unisex' ? 'Women and men' : side === 'men' ? 'Men' : 'Women'
}

const items = (n: number) => (n === 1 ? '1 item' : `${n} items`)

export default async function SideHome({ params }: { params: Promise<{ side: string }> }) {
  // Checked before anything streams, so an unknown first segment (/kids) answers with a 404 status.
  const side = asSide((await params).side)
  if (!side) notFound()
  // The store's settings and facts now (the season, the promises, the gift card's smallest value):
  // the words themselves move to the home pages documents with the home pages assignment.
  const [settings, facts] = await Promise.all([getSettings(), getFacts()])
  const { policies } = settings
  const { whatsappHref } = derivedSettings(settings)
  const campaign = campaignsWith(facts)[side]
  const atelierBand = atelierWith(facts)

  const [categories, newShown, newCount, fabrics, lookPieces, lead, feature, gifts] = await Promise.all([
    getCategories(side),
    listProducts({ side, isNew: true, limit: 4 }),
    countNewArrivals(side),
    getFabrics(),
    getLookPieces(campaign.look),
    getProduct(campaign.look[0]!),
    getProduct(campaign.categoryFeature.slug),
    listProducts({ slugs: campaign.gifts }),
  ])
  // A single new arrival is shown beside a second photograph of it, so the row reads as a feature.
  const [stock, newFeature] = await Promise.all([
    getCardStock([...newShown, ...gifts].map((p) => p.id)),
    newShown.length === 1 ? getProduct(newShown[0]!.slug) : null,
  ])
  const featureImage = newFeature?.images.find((i) => i.role === 'gallery') ?? null
  const newHeadSpan = featureImage ? 1 : 4 - newShown.length
  const lineFor = (p: ProductCardData) => (stock[p.id] ? stockLine(stock[p.id]!) : null)

  const shownCategories = categories.filter((c) => c.count > 0)
  const shownFabrics = fabrics.filter((f) => f.count > 0)
  // The swatches share the row (auto-fit), so their width follows how many fabrics are shown.
  const fabricColumns = Math.min(Math.max(shownFabrics.length, 1), 6)
  const fabricSizes = [
    `(min-width: 1440px) ${Math.ceil((1312 - (fabricColumns - 1) * 24) / fabricColumns)}px`,
    `(min-width: 1080px) ${Math.ceil(91 / Math.min(fabricColumns, 4))}vw`,
    `(min-width: 768px) ${Math.ceil(91 / Math.min(fabricColumns, 4))}vw`,
    '46vw',
  ].join(', ')
  const giftFrom = Math.min(policies.giftCardFrom, ...gifts.map((g) => g.price)) as Paise

  const model = lead?.details.model
  const heroCaption = [model ? `The model is ${heightLabel(model.heightCm)} and wears size ${model.size}.` : null, photoCredit(campaign.hero.src)]
    .filter(Boolean)
    .join(' ')

  // The journal's stories as published in the office (Site, Journal): this side's newest leads.
  const stories = await listStories()
  const leadStory = stories.find((s) => s.side === side || s.side === 'both') ?? stories[0]
  const moreStories = stories.filter((s) => s.slug !== leadStory?.slug).slice(0, 3)
  // The gifting band opens with the announcement's first sentence, as it is on the shop now.
  const giftLine = `${settings.announcement.text.split('. ')[0]?.replace(/\.$/, '')}.`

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
      {gifts.length ? (
        <li>
          <a href="#home-gifts" className={styles.categoryRow}>
            <span className={styles.categoryName}>{gifting.categoryLabel}</span>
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
          <HeroPicture campaign={campaign} />
          <figcaption className={`page-width ${styles.heroCaption}`}>
            <span>
              <i className={styles.heroTitle}>{campaign.heroTitle}</i> {heroCaption}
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
              <Headline text={campaign.headline.text} chalk={campaign.headline.chalk} />
            </h1>
          </div>
          <div className={styles.introText}>
            <p className={styles.introParagraph}>{campaign.intro}</p>
            <div className={styles.introActions}>
              <Button href={campaign.primary.href} className={styles.primary}>
                {campaign.primary.label}
              </Button>
              <Link href={campaign.secondary.href} className={styles.textLink}>
                {campaign.secondary.label}
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ───────── Shop by category (from 768 px: first, beside the photograph, as on Home) ───────── */}
      <section aria-labelledby="home-categories" className={`page-width ${styles.section} ${styles.categoriesWide}`}>
        <h2 id="home-categories" className={`${styles.h2} ${styles.categoriesTitle}`}>
          Shop by category
        </h2>
        <div className={styles.categories} style={{ '--category-rows': shownCategories.length + (gifts.length ? 1 : 0) } as CSSProperties}>
          {categoryIndex}
          {feature ? <CategoryFeature product={feature} position={campaign.categoryFeature.position} /> : null}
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

      {/* ───────── Gifts ───────── */}
      {gifts.length ? (
        <section aria-labelledby="home-gifts-title" id="home-gifts" className={`page-width ${styles.section} ${styles.gifts}`}>
          <div className={styles.sectionHead}>
            <div className={styles.giftsHead}>
              <h2 id="home-gifts-title" className={styles.h2}>
                {gifting.title}
              </h2>
              <p className={styles.giftsText}>
                <span>{giftLine}</span>
                <span className={styles.muted}>{gifting.note}</span>
              </p>
            </div>
          </div>
          <ul role="list" className={styles.giftGrid} aria-label={gifting.title}>
            {gifts.map((product, index) => (
              <li key={product.id} className={index === 0 ? styles.giftWide : undefined}>
                <ProductCard
                  product={product}
                  kicker={forWhom(product.side)}
                  stockLine={lineFor(product)}
                  className={index === 0 ? styles.wideCard : undefined}
                  frameAspect={index === 0 ? 3 / 2 : undefined}
                  sizes={
                    index === 0
                      ? '(min-width: 1440px) 644px, (min-width: 1080px) 45vw, 92vw'
                      : '(min-width: 1440px) 310px, (min-width: 1080px) 22vw, 46vw'
                  }
                />
              </li>
            ))}
            <li>
              <GiftCardTile from={policies.giftCardFrom as Paise} wordmark={settings.store.wordmark} />
            </li>
          </ul>
        </section>
      ) : null}

      {/* ───────── The atelier ───────── */}
      <section aria-labelledby="home-atelier" className={`inverse ${styles.atelier}`}>
        <Selvedge inverse />
        <div className={`page-width ${styles.atelierInner}`}>
          <figure className={styles.atelierFigure}>
            <AtelierImage />
            <figcaption className={styles.atelierCaption}>
              {atelierBand.caption} {photoCredit(atelierBand.image.src)}
            </figcaption>
          </figure>
          <div className={styles.atelierText}>
            <p className={styles.atelierKicker}>The atelier</p>
            <h2 id="home-atelier" className={styles.h2}>
              {atelierBand.title}
            </h2>
            <p className={styles.atelierIntro}>{atelierBand.intro}</p>
            <dl className={styles.atelierList}>
              {atelierBand.details.map((d) => (
                <div key={d.term} className={styles.atelierRow}>
                  <dt>{d.term}</dt>
                  <dd>{d.text}</dd>
                </div>
              ))}
            </dl>
            <p className={styles.atelierServices}>{atelierBand.services}</p>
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

      {/* ───────── Shop by fabric ───────── */}
      {shownFabrics.length ? (
        <section aria-labelledby="home-fabrics" className={`page-width ${styles.section}`}>
          <div className={styles.sectionHead}>
            <h2 id="home-fabrics" className={styles.h2}>
              Shop by fabric
            </h2>
            <Link href="/fabrics" className={styles.textLink}>
              All fabrics ({fabrics.length})
            </Link>
          </div>
          <ul role="list" className={styles.fabricGrid}>
            {shownFabrics.map((fabric) => (
              <li key={fabric.slug}>
                <FabricCard fabric={fabric} sizes={fabricSizes} />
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
              // Beside the list of stories once the band is wide enough for both, full width before.
              sizes="(min-width: 1440px) 790px, (min-width: 976px) 56vw, 92vw"
              className={styles.leadStory}
            />
            <ul role="list" className={styles.storyList}>
              {moreStories.map((story) => (
                <li key={story.slug}>
                  <StoryCard story={story} variant="row" side={side} />
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      {/* ───────── Services ───────── */}
      <section aria-labelledby="home-services" className={`page-width ${styles.services}`}>
        <h2 id="home-services" className={styles.servicesTitle}>
          Our services
        </h2>
        <div className={styles.servicesWide}>
          <p className={styles.servicesSentence}>
            Delivery and returns are complimentary across India, as are sleeve and hem alterations within{' '}
            {policies.alterationDays}&nbsp;days. We repair what we make for as long as you wear&nbsp;it.
          </p>
          <p className={styles.servicesLinks}>
            <Link href="/services/fittings">Book a fitting</Link>
            <a href={whatsappHref}>Chat with a client advisor on WhatsApp</a>
          </p>
        </div>
        <ul className={styles.servicesList}>
          <li>
            <Link href="/help/delivery" className={styles.serviceRow}>
              <span className={styles.serviceText}>
                <span className={styles.serviceName}>Delivery and returns</span>
                <span className={styles.serviceDetail}>
                  Complimentary across India. Free returns within {policies.returnDays}&nbsp;days, with doorstep pickup.
                </span>
              </span>
              <Icon name="chevron-right" size={16} />
            </Link>
          </li>
          <li>
            <Link href="/services/fittings#alterations" className={styles.serviceRow}>
              <span className={styles.serviceText}>
                <span className={styles.serviceName}>Alterations</span>
                <span className={styles.serviceDetail}>
                  Complimentary sleeve and hem alterations within {policies.alterationDays}&nbsp;days.
                </span>
              </span>
              <Icon name="chevron-right" size={16} />
            </Link>
          </li>
          <li>
            <Link href="/services/fittings#repairs" className={styles.serviceRow}>
              <span className={styles.serviceText}>
                <span className={styles.serviceName}>Repairs</span>
                <span className={styles.serviceDetail}>For everything we make, for as long as you own it.</span>
              </span>
              <Icon name="chevron-right" size={16} />
            </Link>
          </li>
        </ul>
      </section>
    </div>
  )
}

/** The headline, with the tailor's chalk under one word. */
function Headline({ text, chalk }: { text: string; chalk: string }) {
  const at = text.indexOf(chalk)
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <ChalkUnderline>{chalk}</ChalkUnderline>
      {text.slice(at + chalk.length)}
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
function HeroPicture({ campaign }: { campaign: Campaign }) {
  const wide = staticImage(campaign.hero.src)
  const tall = staticImage(campaign.phoneHero.src)
  const common = { alt: campaign.hero.alt, sizes: '100vw', quality: 75 }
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
            '--hero-position': campaign.hero.position ?? '50% 50%',
            '--hero-position-phone': campaign.phoneHero.position ?? '50% 50%',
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
        <i className={styles.heroTitle}>
          {product.name} {product.fabricLine}.
        </i>
        <Link href={`/products/${product.slug}`} className={styles.captionLink}>
          Shop {inSentence(product.name)}
        </Link>
      </figcaption>
    </figure>
  )
}

function AtelierImage() {
  const { src, width, height } = staticImage(atelier.image.src)
  return (
    <Image
      src={src}
      width={width}
      height={height}
      alt={atelier.image.alt}
      // Beside the text once the band is wide enough for both (home.module.css), full width before.
      sizes="(min-width: 1440px) 680px, (min-width: 972px) 48vw, (min-width: 768px) 92vw, 100vw"
      className={styles.atelierImage}
    />
  )
}

/** The gift card, drawn as the card itself: indigo, the wordmark and the inverse selvedge. */
function GiftCardTile({ from, wordmark }: { from: Paise; wordmark: string }) {
  return (
    <article className={styles.giftCard}>
      <div className={styles.giftCardMedia} aria-hidden="true">
        <span className={styles.giftCardFace}>
          <WovenLabel size="sm" className={styles.giftCardLabel}>
            Gift card
          </WovenLabel>
          <span className={styles.giftCardMark}>{wordmark}</span>
          <Selvedge inverse className={styles.giftCardEdge} />
        </span>
      </div>
      <div className={styles.giftCardWords}>
        <span className={styles.giftCardKicker}>Women and men</span>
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
