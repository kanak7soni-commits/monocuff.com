import Link from 'next/link'
import type { CSSProperties } from 'react'
import { readTimeLabel } from '@/content/text'
import type { JournalStory } from '@/content/types'
import { editorialImage, storyHeroSizes } from '@/lib/images'
import { formatINR, sum } from '@/lib/money'
import { cardImageSizes, lowStockOf, stockLine } from '@/lib/product-display'
import { returnsSentence, returnTerms } from '@/lib/return-terms'
import { articleJsonLd, breadcrumbJsonLd } from '@/lib/structured-data'
import { listProducts } from '@/server/catalog'
import { getCardStock, getLookPieces } from '@/server/editorial'
import { getSettings } from '@/server/site'
import { getStoryGroundsLeftOut } from '@/server/site/dye-book'
import { getShopScope } from '@/server/site/sides'
import { railPlan } from '@/lib/rails'
import { railParts, railSection } from '@/ui/RailForms'
import { ContentBlocks, contentDate, FigureView } from '@/ui/ContentPage'
import { JsonLd } from '@/ui/JsonLd'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { ShopTheLook } from '@/ui/ShopTheLook'
import { inSentence, shopAllLabel } from '@/ui/ShopTheLook/words'
import { journalLabel, StoryCard } from '@/ui/StoryCard'
import { Typeset } from '@/ui/Typeset'
import styles from './journal.module.css'

/*
 * A journal story as the shop shows it (Journal board): the full-bleed photograph under the title
 * and byline, the text at 21 px with a drop cap, captioned photographs, the pull quote with the
 * chalk bracket, "Shop the story" and "Read next". Used by the story's page and by the office's
 * preview of a draft (/admin/preview/stories/<id>), so the preview is the shop's own article.
 */

/** The story's seasonal ground, from its photographs (DESIGN.md §4.5). Left out where the shop's words could not be read on it. */
function themeStyle(theme: JournalStory['theme']): CSSProperties | undefined {
  if (!theme) return undefined
  const hairline = theme === 'rust' ? 'var(--c-rust-hairline)' : 'var(--hairline)'
  const caption = theme === 'rust' ? 'var(--c-rust-caption)' : `var(--c-${theme}-meta)`
  return {
    '--story-ground': `var(--c-${theme}-ground)`,
    '--story-meta': `var(--c-${theme}-meta)`,
    '--story-kicker': `var(--c-${theme}-meta)`,
    '--story-caption': caption,
    '--story-hairline': hairline,
  } as CSSProperties
}

/** "Written by Meera Iyer." and, when one photographer took every photograph, "Photographs by Pew Nguyen." */
function byline(story: JournalStory): string {
  return [story.author ? `Written by ${story.author}.` : null, story.photographer ? `Photographs by ${story.photographer}.` : null].filter(Boolean).join(' ')
}

export interface StoryArticleProps {
  /** The story as the shop shows it (facts filled in, shown as the shop sells now). A draft in the office's preview may have no main photograph yet (`hero.src` empty). */
  story: JournalStory
  /** The story offered as Read next (readNextFor), or null. */
  next: JournalStory | null
}

export async function StoryArticle({ story, next }: StoryArticleProps) {
  const blockSlugs = story.blocks.flatMap((b) => (b.type === 'product' ? [b.slug] : []))
  const [cards, pieces, settings, scope, leftOut] = await Promise.all([
    listProducts({ slugs: [...new Set([...story.productSlugs, ...blockSlugs])] }),
    getLookPieces(story.productSlugs),
    getSettings(),
    getShopScope(),
    getStoryGroundsLeftOut(),
  ])
  const bySlug = Object.fromEntries(cards.map((c) => [c.slug, c]))
  const shopCards = story.productSlugs.flatMap((slug) => (bySlug[slug] ? [bySlug[slug]] : []))
  const stock = await getCardStock(shopCards.map((c) => c.id))
  const low = lowStockOf(settings.policies)
  const total = sum(pieces.map((p) => p.price))
  const columns = { phone: 2, tablet: 3, desktop: shopCards.length >= 4 ? 4 : 3 } as const
  // Shop the story by count (SIDES.md §11.3) while the shop sells one side: one or two pieces sit
  // beside their heading, none leaves Read next as the band; three or more as built, an odd count on
  // phones putting the first card across both columns. With both sides open: as built.
  const only = scope.only
  const plan = railPlan('story', shopCards.length, { designed: only !== null })
  const form = railSection(plan)
  const short = only !== null && shopCards.length > 0 && shopCards.length < 3
  const builtSizes = cardImageSizes({ ...columns, desktop: columns.desktop === 4 ? 5 : 4 })
  const cardSizes = (index: number) => (form.className ? (index === 0 ? plan.firstSizes : plan.sizes) : builtSizes)
  const shopWords = pieces.length ? (
    <>
      <p className={styles.shopNote}><Typeset text={`${returnsSentence(returnTerms(settings.policies))} Prices include GST.`} /></p>
      {pieces.length > 1 ? (
        <ShopTheLook
          pieces={pieces}
          title="Shop the story"
          label={`${shopAllLabel(pieces.length)}, ${formatINR(total)}`}
          appearance="primary"
          fallbackHref={pieces[0]!.href}
        />
      ) : (
        <Link href={pieces[0]!.href} className={styles.shopOne}>
          <Typeset text={`Shop ${inSentence(pieces[0]!.name)}`} />
        </Link>
      )}
    </>
  ) : null
  const readNext = next ? (
    <aside aria-label="Read next" className={styles.readNext}>
      <StoryCard
        story={next}
        variant="tile"
        kicker="Read next"
        headingLevel={3}
        sizes="(min-width: 1440px) 310px, (min-width: 1080px) 22vw, (min-width: 768px) 200px, 104px"
        className={styles.readNextCard}
      />
    </aside>
  ) : null

  return (
    <div className={styles.themed} style={story.theme && leftOut.includes(story.theme) ? undefined : themeStyle(story.theme)}>
      <JsonLd
        data={[
          articleJsonLd({ ...story, hero: { src: story.hero.src, alt: story.hero.alt } }, settings.store.name),
          breadcrumbJsonLd([{ label: 'Journal', href: '/journal' }, { label: story.title, href: story.href }]),
        ]}
      />
      <article className={styles.article}>
        <header className={`page-width ${styles.storyHeader}`}>
          <div className={styles.storyTitleBlock}>
            <Link href="/journal" className={styles.kicker}>
              <Typeset text={journalLabel(story, only)} />
            </Link>
            <h1 className={styles.storyTitle}>
              <Typeset text={story.title} />
            </h1>
            <div className={styles.standfirstRow}>
              <p className={styles.standfirst}>
                <Typeset text={story.standfirst} />
              </p>
              <div className={styles.byline}>
                <span>
                  <Typeset text={byline(story)} />
                </span>
                <span>
                  <time dateTime={story.date}>{contentDate(story.date)}</time>
                </span>
                <span>{readTimeLabel(story.readMinutes)}</span>
              </div>
            </div>
          </div>
          {story.hero.src ? <FigureView figure={story.hero} sizes={storyHeroSizes(editorialImage(story.hero))} preload className={styles.storyHero} /> : null}
        </header>

        <div className={`page-width ${styles.storyBody}`}>
          <ContentBlocks blocks={story.blocks} variant="story" products={bySlug} />
        </div>
      </article>

      {only !== null && shopCards.length === 0 && next ? (
        // Nothing of the story on sale: no "Shop the story", and Read next leads the band as the
        // journal's lead does (SIDES.md §11.3).
        <section aria-labelledby="read-next" className={`page-width ${styles.shopStory}`}>
          <h2 id="read-next" className={styles.h2}>
            Read next
          </h2>
          <StoryCard
            story={next}
            variant="lead"
            kicker={journalLabel(next, only)}
            standfirst
            sizes="(min-width: 1440px) 750px, (min-width: 1080px) 54vw, 92vw"
            className={styles.readNextLead}
          />
        </section>
      ) : short ? (
        <section aria-labelledby="shop-the-story" className={`page-width ${styles.shopStory}`}>
          <div className={shopCards.length === 2 ? `${styles.shopShort} ${styles.shopTwo}` : `${styles.shopShort} ${styles.shopOnly}`}>
            <h2 id="shop-the-story" className={`${styles.h2} ${styles.shopTitle}`}>
              Shop the story
            </h2>
            {shopWords ? <div className={styles.shopWords}>{shopWords}</div> : null}
            <div className={styles.shopCardsShort}>
              <ProductGrid columns={shopCards.length === 2 ? { phone: 2, tablet: 2, desktop: 2 } : { phone: 1, tablet: 1, desktop: 1 }} label="Shop the story">
                {shopCards.map((card) => (
                  <ProductCard key={card.id} product={card} stockLine={stock[card.id] ? stockLine(stock[card.id]!, low) : null} sizes={plan.sizes} />
                ))}
              </ProductGrid>
            </div>
            {readNext ? <div className={styles.shopNext}>{readNext}</div> : null}
          </div>
        </section>
      ) : shopCards.length || next ? (
        <section aria-labelledby="shop-the-story" className={[`page-width ${styles.shopStory}`, form.className].filter(Boolean).join(' ')} style={form.style}>
          <h2 id="shop-the-story" className={styles.h2}>
            Shop the story
          </h2>
          <div className={styles.shopGrid} style={{ '--cards': columns.desktop } as CSSProperties}>
            <div className={styles.shopCards}>
              <ProductGrid columns={columns} label="Shop the story" className={form.className ? railParts.cards : undefined}>
                {shopCards.map((card, index) => (
                  <ProductCard
                    key={card.id}
                    product={card}
                    stockLine={stock[card.id] ? stockLine(stock[card.id]!, low) : null}
                    // From 1080 px Read next takes a column as wide as a card beside them.
                    sizes={cardSizes(index)}
                  />
                ))}
              </ProductGrid>
              {shopWords ? <div className={styles.shopFooter}>{shopWords}</div> : null}
            </div>
            {readNext}
          </div>
        </section>
      ) : null}
    </div>
  )
}
