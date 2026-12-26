import Image from 'next/image'
import type { ReactNode } from 'react'
import type { ContentPage } from '@/content/types'
import { coverSizes, cropStyle, editorialImage } from '@/lib/images'
import type { SizeCharts } from '@/lib/site/size-charts'
import type { ProductCardData } from '@/server/catalog'
import { Button } from '@/ui/Button'
import { Typeset } from '@/ui/Typeset'
import { ContentBlocks } from './Blocks'
import { InlineText } from './InlineText'
import styles from './CampaignPage.module.css'

export interface CampaignPageProps {
  page: ContentPage
  /** Catalogue cards for `product` blocks, by slug. */
  products?: Record<string, ProductCardData>
  sizeCharts?: SizeCharts
  /** Anything after the sections (for example structured data). */
  children?: ReactNode
}

/** The frame the photograph fills: 21 : 9 from 768 px, 4 : 5 on phones (CampaignPage.module.css). */
const HERO_FRAMES = [21 / 9, 4 / 5]

/**
 * A campaign page (Site, Pages: /offers/…): a photograph across the whole screen, then the title, a
 * line and one filled button, then the sections in the page's full width, so a row of products runs
 * four across. It has no side list: it belongs to no part of the footer.
 */
export function CampaignPage({ page, products, sizeCharts, children }: CampaignPageProps) {
  const action = page.actions?.[0]
  const photo = page.hero ? editorialImage(page.hero) : null
  return (
    <div>
      {page.hero && photo ? (
        <div className={styles.hero}>
          <Image src={photo.src} width={photo.width} height={photo.height} alt={page.hero.alt} sizes={coverSizes('(min-width: 768px) 100vw, 100vw', photo, HERO_FRAMES)} preload fetchPriority="high" style={cropStyle(page.hero)} className={styles.photo} />
        </div>
      ) : null}
      <div className={`page-width ${styles.page}`}>
        {page.hero ? <HeroCredit src={page.hero.src} /> : null}
        <header className={styles.header}>
          <h1 className={styles.title}>
            <Typeset text={page.title} />
          </h1>
          {page.intro ? (
            <p className={styles.intro}>
              <InlineText text={page.intro} />
            </p>
          ) : null}
          {action ? (
            <Button href={action.href} className={styles.action}>
              <Typeset text={action.label} />
            </Button>
          ) : null}
        </header>
        <ContentBlocks blocks={page.blocks} products={products} sizeCharts={sizeCharts} roomy />
        {children}
      </div>
    </div>
  )
}

/** Who took the photograph (Site, Photographs), or that it is an illustration, as under the home page's own. */
async function HeroCredit({ src }: { src: string }) {
  const [{ photographCredit }, { getSettings }] = await Promise.all([import('@/server/site/home'), import('@/server/site')])
  const credit = await photographCredit(src, (await getSettings()).store.name)
  return credit ? <p className={styles.credit}>{credit}</p> : null
}
