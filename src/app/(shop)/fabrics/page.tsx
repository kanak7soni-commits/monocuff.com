import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { linksIn } from '@/content/text'
import { pageMetadata } from '@/lib/metadata'
import { fabricIndexForm, fabricIndexSizes } from '@/lib/site/catalogue'
import { leadsSomewhere } from '@/lib/site/links'
import { getFabrics } from '@/server/catalog'
import { openAddresses } from '@/server/open-addresses'
import { getDocument, getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { shopLink } from '@/server/standing-collections'
import { Button } from '@/ui/Button'
import { InlineText } from '@/ui/ContentPage/InlineText'
import { EmptyView } from '@/ui/EmptyView'
import { FabricCard } from '@/ui/FabricCard'
import { Typeset } from '@/ui/Typeset'
import styles from './fabrics.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const [index, fabrics, settings] = await Promise.all([getDocument('fabrics.index'), getFabrics(), getSettings()])
  // With no fabric shown it has nothing to offer a search engine yet, like an empty collection.
  return pageMetadata({ title: index.title, description: index.description, path: '/fabrics', noIndex: fabrics.length === 0, store: settings.store })
}

/*
 * The swatch grid follows how many fabrics there are (SIDES.md §9, decision 30, and
 * `fabricIndexForm`): two columns on phones whatever the count; from 1080 px the three, four or five
 * columns that leave the last row fullest (five of them from 768 px, otherwise three columns on
 * tablets), and one or two fabrics in the first columns of three with the closing line beside them.
 */

/** Shop by fabric: every fabric we use, as photographed swatches, each leading to its page. Its words are Site, Fabrics page. */
export default async function FabricsPage() {
  const [index, fabrics, open] = await Promise.all([getDocument('fabrics.index'), getFabrics(), openAddresses()])
  if (!index.shown) notFound()
  if (!fabrics.length) return <NoFabrics title={index.title} />
  // A closing line that points to a story or page not on the shop waits until it is.
  const closing = index.closing && linksIn(index.closing).every((link) => leadsSomewhere(link.href, open)) ? index.closing : null
  const form = fabricIndexForm(fabrics.length)
  const sizes = fabricIndexSizes(form)
  const formClass = form.kind === 'columns' ? styles[`columns${form.columns}`] : styles.beside
  return (
    <div className={`page-width ${styles.page}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>
          <Typeset text={index.title} />
        </h1>
        <p className={styles.intro}>
          <Typeset text={index.intro} />
        </p>
      </header>
      <div className={form.kind === 'beside' ? styles.besideFrame : undefined}>
        <ul role="list" className={`${styles.grid} ${formClass}`}>
          {fabrics.map((fabric, index) => (
            <li key={fabric.slug}>
              <FabricCard fabric={fabric} headingLevel={2} sizes={sizes} eager={index < 4} />
            </li>
          ))}
        </ul>
        {closing ? (
          <p className={styles.footnote}>
            <InlineText text={closing} />
          </p>
        ) : null}
      </div>
    </div>
  )
}

/** Before the first fabric is added, or while each is hidden: nothing to introduce, so the page says so as an empty collection does and leads to what the shop sells. */
async function NoFabrics({ title }: { title: string }) {
  const scope = await getShopScope()
  const shop = await shopLink(scope.only ?? 'men', scope)
  return (
    <div className={`page-width ${styles.page}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>
          <Typeset text={title} />
        </h1>
      </header>
      <EmptyView id="no-fabrics" title="No fabrics available" text="There are currently no fabrics available. Please check back soon, or explore our collections.">
        <Button href={shop.href} className={styles.wayOn}>
          <Typeset text={shop.label} />
        </Button>
      </EmptyView>
    </div>
  )
}
