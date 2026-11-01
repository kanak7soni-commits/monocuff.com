import type { Metadata } from 'next'
import Link from 'next/link'
import { pageMetadata } from '@/lib/metadata'
import { getFabrics } from '@/server/catalog'
import { getSettings } from '@/server/site'
import { FabricCard } from '@/ui/FabricCard'
import styles from './fabrics.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Fabrics',
    description: 'Where each of our fabrics is woven, what it weighs, and the coats, knitwear and dresses we make from it.',
    path: '/fabrics',
    siteName: settings.store.name,
  })
}

/*
 * The swatch widths of the grid below: two columns on phones, three on tablets, then as many 210 px
 * columns as fit (four at 1080 px, five from about 1300 px, 245 px wide at 1440 px).
 */
const SWATCH_SIZES = '(min-width: 1440px) 245px, (min-width: 1080px) 21vw, (min-width: 768px) 30vw, 46vw'

/** Shop by fabric: every fabric we use, as photographed swatches, each leading to its story. */
export default async function FabricsPage() {
  const fabrics = await getFabrics()
  return (
    <div className={`page-width ${styles.page}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>Fabrics</h1>
        <p className={styles.intro}>
          Where each fabric is woven, what it weighs, and what we make from it. Every one is bought from the mill that weaves it.
        </p>
      </header>
      <ul role="list" className={styles.grid}>
        {fabrics.map((fabric, index) => (
          <li key={fabric.slug}>
            <FabricCard fabric={fabric} headingLevel={2} sizes={SWATCH_SIZES} eager={index < 4} />
          </li>
        ))}
      </ul>
      <p className={styles.footnote}>
        Why our coats are cut one layer at a time, so the nap of the fabric runs the same way on every piece:{' '}
        <Link href="/journal/why-we-cut-one-layer-at-a-time">read the story from the cutting table</Link>.
      </p>
    </div>
  )
}
