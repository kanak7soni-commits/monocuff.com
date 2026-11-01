import Link from 'next/link'
import type { CSSProperties } from 'react'
import { readTimeLabel } from '@/content/text'
import type { JournalStory } from '@/content/types'
import { formatINR, sum } from '@/lib/money'
import { cardImageSizes, stockLine } from '@/lib/product-display'
import { articleJsonLd, breadcrumbJsonLd } from '@/lib/structured-data'
import { listProducts } from '@/server/catalog'
import { getCardStock, getLookPieces } from '@/server/editorial'
import { getSettings } from '@/server/site'
import { ContentBlocks, contentDate, FigureView } from '@/ui/ContentPage'
import { JsonLd } from '@/ui/JsonLd'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { ShopTheLook } from '@/ui/ShopTheLook'
import { inSentence, shopAllLabel } from '@/ui/ShopTheLook/words'
import { journalLabel, StoryCard } from '@/ui/StoryCard'
import styles from './journal.module.css'

/*
 * A journal story as the shop shows it (Journal board): the full-bleed photograph under the title
 * and byline, the text at 21 px with a drop cap, captioned photographs, the pull quote with the
 * chalk bracket, "Shop the story" and "Read next". Used by the story's page and by the office's
 * preview of a draft (/admin/preview/stories/<id>), so the preview is the shop's own article.
 */

/** The story's seasonal ground, from its photographs (DESIGN.md §4.5). */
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

/** "Words by Meera Iyer. Photographs by cottonbro studio." */
function byline(story: JournalStory): string {
  return story.photographer ? `Words by ${story.author}. Photographs by ${story.photographer}.` : `Words by ${story.author}.`
}

export interface StoryArticleProps {
  /** The story as the shop shows it (facts filled in, shown as the shop sells now). */
  story: JournalStory
  /** The story offered as Read next (readNextFor), or null. */
  next: JournalStory | null
}

export async function StoryArticle({ story, next }: StoryArticleProps) {
  const blockSlugs = story.blocks.flatMap((b) => (b.type === 'product' ? [b.slug] : []))
  const [cards, pieces, settings] = await Promise.all([
    listProducts({ slugs: [...new Set([...story.productSlugs, ...blockSlugs])] }),
    getLookPieces(story.productSlugs),
    getSettings(),
  ])
  const bySlug = Object.fromEntries(cards.map((c) => [c.slug, c]))
  const shopCards = story.productSlugs.flatMap((slug) => (bySlug[slug] ? [bySlug[slug]] : []))
  const stock = await getCardStock(shopCards.map((c) => c.id))
  const total = sum(pieces.map((p) => p.price))
  const columns = { phone: 2, tablet: 3, desktop: shopCards.length >= 4 ? 4 : 3 } as const

  return (
    <div className={styles.themed} style={themeStyle(story.theme)}>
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
              {journalLabel(story)}
            </Link>
            <h1 className={styles.storyTitle}>{story.title}</h1>
            <div className={styles.standfirstRow}>
              <p className={styles.standfirst}>{story.standfirst}</p>
              <div className={styles.byline}>
                <span>{byline(story)}</span>
                <span>
                  <time dateTime={story.date}>{contentDate(story.date)}</time>
                </span>
                <span>{readTimeLabel(story.readMinutes)}</span>
              </div>
            </div>
          </div>
          <FigureView figure={story.hero} sizes="(min-width: 1440px) 1312px, 92vw" preload className={styles.storyHero} />
        </header>

        <div className={`page-width ${styles.storyBody}`}>
          <ContentBlocks blocks={story.blocks} variant="story" products={bySlug} />
        </div>
      </article>

      {shopCards.length || next ? (
        <section aria-labelledby="shop-the-story" className={`page-width ${styles.shopStory}`}>
          <h2 id="shop-the-story" className={styles.h2}>
            Shop the story
          </h2>
          <div className={styles.shopGrid} style={{ '--cards': columns.desktop } as CSSProperties}>
            <div className={styles.shopCards}>
              <ProductGrid columns={columns} label="Shop the story">
                {shopCards.map((card) => (
                  <ProductCard
                    key={card.id}
                    product={card}
                    stockLine={stock[card.id] ? stockLine(stock[card.id]!) : null}
                    // From 1080 px Read next takes a column as wide as a card beside them.
                    sizes={cardImageSizes({ ...columns, desktop: columns.desktop === 4 ? 5 : 4 })}
                  />
                ))}
              </ProductGrid>
              {pieces.length ? (
                <div className={styles.shopFooter}>
                  <p className={styles.shopNote}>Complimentary delivery and returns across India. Prices include GST.</p>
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
                      Shop {inSentence(pieces[0]!.name)}
                    </Link>
                  )}
                </div>
              ) : null}
            </div>
            {next ? (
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
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  )
}
