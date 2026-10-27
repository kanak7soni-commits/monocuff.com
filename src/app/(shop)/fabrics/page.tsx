import Link from 'next/link'
import { pageMetadata } from '@/lib/metadata'
import { getFabrics } from '@/server/catalog'
import { FabricCard } from '@/ui/FabricCard'
import styles from './fabrics.module.css'

export const metadata = pageMetadata({
  title: 'Fabrics',
  description: 'Where each of our fabrics is woven, what it weighs, and the coats, knitwear and dresses we make from it.',
  path: '/fabrics',
})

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
            <FabricCard fabric={fabric} headingLevel={2} sizes={index < 4 ? '(min-width: 1080px) 23vw, (min-width: 768px) 30vw, 46vw' : undefined} />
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
