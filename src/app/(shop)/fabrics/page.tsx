import type { Metadata } from 'next'
import Link from 'next/link'
import { pageMetadata } from '@/lib/metadata'
import { fabricIndexForm, fabricIndexSizes } from '@/lib/site/catalogue'
import { scopeOf, type ShopState } from '@/lib/sides'
import { getFabrics } from '@/server/catalog'
import { getSettings } from '@/server/site'
import { FabricCard } from '@/ui/FabricCard'
import styles from './fabrics.module.css'

/** The description for search engines, naming only what the fabrics shown are made into (SIDES.md §9). */
const DESCRIPTIONS: Record<ShopState, string> = {
  both: 'Where each of our fabrics is woven, what it weighs, and the coats, knitwear and dresses we make from it.',
  women: 'Where each of our fabrics is woven, what it weighs, and the coats and dresses we make from it.',
  men: 'Where each of our fabrics is woven, what it weighs, and the coats and knitwear we make from it.',
}

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Fabrics',
    description: DESCRIPTIONS[scopeOf(settings.sides).state],
    path: '/fabrics',
    siteName: settings.store.name,
    sides: settings.sides,
  })
}

/*
 * The swatch grid follows how many fabrics there are (SIDES.md §9, decision 30): two columns on
 * phones and three on tablets whatever the count; from 1080 px, five or more in as many 210 px
 * columns as fit (four at 1080 px, five from about 1300 px, 245 px wide at 1440 px), three or four
 * in that many equal columns, and one or two in the first columns of a three-column grid with the
 * closing line beside them in the last.
 */

/** Shop by fabric: every fabric we use, as photographed swatches, each leading to its story. */
export default async function FabricsPage() {
  const fabrics = await getFabrics()
  const form = fabricIndexForm(fabrics.length)
  const sizes = fabricIndexSizes(form)
  const formClass = form.kind === 'columns' ? styles[`columns${form.columns}`] : form.kind === 'beside' ? styles.beside : ''
  return (
    <div className={`page-width ${styles.page}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>Fabrics</h1>
        <p className={styles.intro}>
          Where each fabric is woven, what it weighs, and what we make from it. Every one is bought from the mill that weaves it.
        </p>
      </header>
      <div className={form.kind === 'beside' ? styles.besideFrame : undefined}>
        <ul role="list" className={formClass ? `${styles.grid} ${formClass}` : styles.grid}>
          {fabrics.map((fabric, index) => (
            <li key={fabric.slug}>
              <FabricCard fabric={fabric} headingLevel={2} sizes={sizes} eager={index < 4} />
            </li>
          ))}
        </ul>
        <p className={styles.footnote}>
          Why our coats are cut one layer at a time, so the nap of the fabric runs the same way on every piece:{' '}
          <Link href="/journal/why-we-cut-one-layer-at-a-time">read the story from the cutting table</Link>.
        </p>
      </div>
    </div>
  )
}
