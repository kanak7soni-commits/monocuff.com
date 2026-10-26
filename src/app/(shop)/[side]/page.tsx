import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { pageMetadata } from '@/lib/metadata'
import { getCategories } from '@/server/catalog'
import type { Side } from '@/theme/store'
import styles from './home.module.css'

/*
 * Provisional side home, so the shop frame can be seen and tested. A later wave replaces the
 * body with the Home and MHome boards; keep generateStaticParams and the notFound() for any other
 * value. (`dynamicParams = false` is not allowed with Cache Components, so an unknown first segment
 * such as /kids reaches this page and is answered with the 404 here.)
 */

/**
 * The side is checked before anything streams so that an unknown first segment answers with a real
 * 404 status; that read of params blocks a navigation by design, so instant validation is off here.
 * Both real sides are prerendered, so navigations to them are served from the static shell anyway.
 */
export const instant = false

export function generateStaticParams(): { side: Side }[] {
  return [{ side: 'women' }, { side: 'men' }]
}

function asSide(value: string): Side | null {
  return value === 'women' || value === 'men' ? value : null
}

export async function generateMetadata({ params }: { params: Promise<{ side: string }> }): Promise<Metadata> {
  const side = asSide((await params).side)
  if (!side) return {}
  return pageMetadata({
    title: side === 'men' ? 'Menswear' : 'Womenswear',
    description:
      side === 'men'
        ? 'Loden and wool coats, tailoring and knitwear for men, made in Portugal and finished by hand.'
        : 'Coats, knitwear and dresses for women, made in Portugal and finished by hand.',
    path: `/${side}`,
  })
}

export default async function SideHome({ params }: { params: Promise<{ side: string }> }) {
  // Checked before anything streams, so an unknown first segment (/kids) answers with a 404 status.
  const side = asSide((await params).side)
  if (!side) notFound()
  const categories = (await getCategories(side)).filter((c) => c.count > 0)

  return (
    <div className={`page-width ${styles.home}`}>
      <h1 className={styles.title}>{side === 'men' ? 'Men' : 'Women'}</h1>
      <section aria-labelledby="home-categories" className={styles.section}>
        <h2 id="home-categories" className={styles.subtitle}>
          Shop by category
        </h2>
        <ul className={styles.list}>
          {categories.map((c) => (
            <li key={c.slug}>
              <Link href={`/${side}/${c.slug}`} className={styles.row}>
                <span className={styles.name}>{c.name}</span>
                <span className={styles.meta}>{c.count === 1 ? '1 item' : `${c.count} items`}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
