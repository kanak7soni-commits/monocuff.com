import Link from 'next/link'
import type { ReactNode } from 'react'
import type { ContentPage as ContentPageData } from '@/content/types'
import { formatFullDate } from '@/lib/dates'
import { linksOn } from '@/lib/site/menus'
import type { LinkShows } from '@/lib/site/settings'
import type { SizeCharts } from '@/lib/site/size-charts'
import type { ProductCardData } from '@/server/catalog'
import { Button } from '@/ui/Button'
import { Typeset } from '@/ui/Typeset'
import { ContentBlocks } from './Blocks'
import { InlineText } from './InlineText'
import { CampaignPage } from './CampaignPage'
import styles from './ContentPage.module.css'

export { ContentBlocks, FigureView, shopLabel, slugify, type ContentBlocksProps, type FigureViewProps } from './Blocks'
export { InlineText, type InlineTextProps } from './InlineText'

export interface SectionNav {
  /** "Customer care", "About", "Legal" */
  title: string
  links: readonly { label: string; href: string; show?: LinkShows }[]
}

/** The first part of an address: "help" for /help/returns, "about" for /about/team and /about. */
const sectionOf = (href: string) => href.split(/[/?#]/).filter(Boolean)[0] ?? ''

/**
 * The footer column a page belongs to ("Customer care", "About", "Legal"), used as the
 * page's section: its title sits above the H1 and its links become the side list. The columns are
 * the live footer (Site, Menus and footer: `getSettings().menus.footer.columns`); the starting
 * content's when none are given. A page the footer does not list (one just added in the office)
 * takes the column that lists the other pages of its part of the site (/help/…, /legal/…,
 * /about/…), so it never stands without its section.
 */
export function sectionFor(href: string, columns: readonly SectionNav[]): SectionNav | null {
  const column =
    columns.find((c) => c.links.some((l) => l.href === href)) ??
    (sectionOf(href) ? columns.find((c) => c.links.some((l) => l.href.startsWith('/') && sectionOf(l.href) === sectionOf(href))) : undefined)
  return column ? { title: column.title, links: column.links } : null
}

/** An ISO date ("2026-10-26") as "26 October 2026", read at noon in India so it never slips a day. */
export function contentDate(iso: string): string {
  return formatFullDate(new Date(`${iso}T12:00:00+05:30`))
}

export interface ContentPageProps {
  page: ContentPageData
  /** The side list and the line above the title: the page's column in the live footer (`sectionFor`), or none. */
  section?: SectionNav | null
  /** Catalogue cards for `product` blocks, by slug. */
  products?: Record<string, ProductCardData>
  /**
   * The size charts for a page with `sizeChart` sections (the size guide). When not given, each
   * chart is read live where it is drawn (getSizeCharts(), cached in the static shell).
   */
  sizeCharts?: SizeCharts
  /** Anything after the blocks (for example structured data). */
  children?: ReactNode
}

/**
 * A help, legal or house page from src/content: the section above the title, the H1, the
 * standfirst, "Last updated" on legal pages, at most one filled action, then the text. From
 * 1080 px a side column lists the other pages of the section and "On this page" (the page's
 * h2s); on smaller screens "On this page" opens above the text and the section's pages follow it.
 * A campaign page has a layout of its own (CampaignPage).
 */
export function ContentPage({ page, section = null, products, sizeCharts, children }: ContentPageProps) {
  if (page.section === 'offers') {
    return (
      <CampaignPage page={page} products={products} sizeCharts={sizeCharts}>
        {children}
      </CampaignPage>
    )
  }
  const toc = page.blocks.flatMap((b) => (b.type === 'h2' ? [{ id: b.id, text: b.text }] : []))
  const showToc = toc.length >= 3
  // As in the footer, a link may be for computers or for phones only (Site, Menus and footer).
  const besideLinks = linksOn('computers', section?.links ?? [])
  const belowLinks = linksOn('phones', section?.links ?? [])

  const sectionList = (links: SectionNav['links']) => (
    <ul className={styles.sectionList}>
      {links.map((link, index) => {
        const current = link.href === page.href
        return (
          <li key={`${index}-${link.href}`}>
            <Link href={link.href} aria-current={current ? 'page' : undefined} className={current ? styles.current : undefined}>
              <Typeset text={link.label} />
            </Link>
          </li>
        )
      })}
    </ul>
  )

  const tocList = (
    <ol className={styles.tocList}>
      {toc.map((item) => (
        <li key={item.id}>
          <a href={`#${item.id}`}>
            <Typeset text={item.text} />
          </a>
        </li>
      ))}
    </ol>
  )

  return (
    <div className={`page-width ${styles.page}`}>
      <header className={styles.header}>
        {section ? (
          <p className={styles.kicker}>
            <Typeset text={section.title} />
          </p>
        ) : null}
        <h1 className={styles.title}>
          <Typeset text={page.title} />
        </h1>
        {page.intro ? (
          <p className={styles.intro}>
            <InlineText text={page.intro} />
          </p>
        ) : null}
        {page.updated ? (
          <p className={styles.updated}>
            Last updated <time dateTime={page.updated}>{contentDate(page.updated)}</time>
          </p>
        ) : null}
        {page.actions?.length ? (
          <div className={styles.actions}>
            {page.actions.map((action, index) => (
              <Button key={action.href} href={action.href} variant={index === 0 ? 'primary' : 'secondary'}>
                <Typeset text={action.label} />
              </Button>
            ))}
          </div>
        ) : null}
      </header>

      <div className={besideLinks.length || showToc ? styles.layout : `${styles.layout} ${styles.single}`}>
        {besideLinks.length || showToc ? (
          <div className={styles.rail}>
            {besideLinks.length ? (
              <nav aria-label={`${section!.title} pages`} className={styles.railGroup}>
                <p className={styles.railTitle}>
                  <Typeset text={section!.title} />
                </p>
                {sectionList(besideLinks)}
              </nav>
            ) : null}
            {showToc ? (
              <nav aria-label="On this page" className={styles.railGroup}>
                <p className={styles.railTitle}>On this page</p>
                {tocList}
              </nav>
            ) : null}
          </div>
        ) : null}

        <div className={styles.body}>
          {showToc ? (
            <details className={styles.tocMobile}>
              <summary className={styles.tocSummary}>On this page</summary>
              <nav aria-label="On this page">{tocList}</nav>
            </details>
          ) : null}
          <ContentBlocks blocks={page.blocks} products={products} sizeCharts={sizeCharts} />
          {children}
        </div>

        {belowLinks.length ? (
          <nav aria-label={`${section!.title} pages`} className={styles.sectionMobile}>
            <h2 className={styles.sectionMobileTitle}>
              <Typeset text={section!.title} />
            </h2>
            {sectionList(belowLinks)}
          </nav>
        ) : null}
      </div>
    </div>
  )
}
