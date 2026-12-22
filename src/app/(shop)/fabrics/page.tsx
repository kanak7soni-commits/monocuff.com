import type { Metadata } from 'next'
import Link from 'next/link'
import { pageMetadata } from '@/lib/metadata'
import { fabricIndexForm, fabricIndexSizes } from '@/lib/site/catalogue'
import { getFabrics } from '@/server/catalog'
import { getSettings, getStory } from '@/server/site'
import { FabricCard } from '@/ui/FabricCard'
import styles from './fabrics.module.css'

/** The description for search engines: true of every fabric, whatever the shop makes in it (design/brand/voice.md). */
const DESCRIPTION = 'A guide to our fabrics: how each one feels, what it weighs, where it is woven, how to care for it and what it is used for.'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Fabrics',
    description: DESCRIPTION,
    path: '/fabrics',
    siteName: settings.store.name,
  })
}

/** The story the closing line links to; the line goes while the story is not on the shop. */
const FABRIC_GUIDE = 'oxford-poplin-or-linen'

/*
 * The swatch grid follows how many fabrics there are (SIDES.md §9, decision 30, and
 * `fabricIndexForm`): two columns on phones whatever the count; five in one row from 768 px;
 * otherwise three columns on tablets and, from 1080 px, six or more in as many 210 px columns as
 * fit, three or four in that many equal columns, and one or two in the first columns of a
 * three-column grid with the closing line beside them in the last.
 */

/** Shop by fabric: every fabric we use, as photographed swatches, each leading to its page. */
export default async function FabricsPage() {
  const [fabrics, guide] = await Promise.all([getFabrics(), getStory(FABRIC_GUIDE)])
  const form = fabricIndexForm(fabrics.length)
  const sizes = fabricIndexSizes(form)
  const formClass = form.kind === 'columns' ? styles[`columns${form.columns}`] : form.kind === 'beside' ? styles.beside : ''
  return (
    <div className={`page-width ${styles.page}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>Fabrics</h1>
        <p className={styles.intro}>
          Learn how each of our fabrics feels, where it is woven and what it is used for.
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
        {guide ? (
          <p className={styles.footnote}>
            Need help choosing? Our guide to <Link href={guide.href}>Oxford, poplin and linen</Link> compares their weight and feel, and
            explains when to wear each.
          </p>
        ) : null}
      </div>
    </div>
  )
}
