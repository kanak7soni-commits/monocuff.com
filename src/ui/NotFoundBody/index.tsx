import Form from 'next/form'
import Link from 'next/link'
import { closedSidePage, notFoundLinks, type ShopScope, type Side } from '@/lib/sides'
import { getCategories } from '@/server/catalog'
import { getShopScope } from '@/server/site/sides'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { PatternPaper } from '@/ui/PatternPaper'
import styles from './NotFoundBody.module.css'

export interface NotFoundBodyProps {
  className?: string
  /**
   * The closed-side page (spec/SIDES.md §10.4): an address of the side that is off. It says the side
   * is not sold at present and offers the side open, Gift cards, Track an order and client services.
   */
  closed?: Side | null
  /** The shop's scope; the live one when left out (the office's preview passes another). */
  scope?: ShopScope
  /**
   * Holds the place of the words while they are worked out for the request (src/app/not-found.tsx):
   * the same layout and height, the words not shown, so nothing moves and no wrong words flash.
   */
  placeholder?: boolean
}

/** The ordinary 404's four links (§10.3): with one side open, its New in and first category with items. */
async function helpfulLinks(scope: ShopScope) {
  if (!scope.only) return notFoundLinks(scope)
  const categories = await getCategories(scope.only, scope)
  const first = categories.find((c) => c.count > 0) ?? categories[0] ?? null
  return notFoundLinks(scope, first)
}

/**
 * The body of the 404 page: a pattern piece on pattern paper (illustration only, no text on
 * it), "We can’t find that page", a site search and four helpful links. Self-contained, so it
 * can sit between any header and footer; the page supplies `<main>`. The same layout serves the
 * closed-side page (`closed`), with its own heading, sentence and links: four rows always.
 */
export async function NotFoundBody({ className, closed = null, scope: given, placeholder = false }: NotFoundBodyProps) {
  const scope = given ?? (await getShopScope())
  const words = closed ? closedSidePage(closed) : null
  const links = words ? words.links : await helpfulLinks(scope)
  return (
    <div className={className ? `${styles.body} ${className}` : styles.body}>
      <div className={styles.figure} aria-hidden="true">
        <PatternPaper className={styles.paper}>
          <PatternPiece />
        </PatternPaper>
      </div>

      <div className={styles.text} {...(placeholder ? { 'aria-hidden': true, inert: true, style: { visibility: 'hidden' as const } } : {})}>
        <div className={styles.heading}>
          <h1 className={styles.title}>{words ? words.title : 'We can’t find that page'}</h1>
          <p className={styles.lede}>{words ? words.lede : 'The link may be out of date, or the page may have moved.'}</p>
        </div>

        <Form action="/search" role="search" className={styles.search}>
          <div className={styles.field}>
            <label htmlFor="not-found-search" className="visually-hidden">
              Search
            </label>
            <Icon name="search" size={16} strokeWidth={1.4} className={styles.searchIcon} />
            <input
              id="not-found-search"
              className={styles.input}
              type="search"
              name="q"
              placeholder="Search"
              autoComplete="off"
              enterKeyHint="search"
            />
          </div>
          <Button type="submit" className={styles.submit}>
            Search
          </Button>
        </Form>

        <nav aria-labelledby="not-found-links" className={styles.links}>
          <h2 id="not-found-links" className={styles.linksTitle}>
            Helpful links
          </h2>
          <ul className={styles.list}>
            {links.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={styles.link}>
                  {link.label}
                  <Icon name="arrow-right" size={16} strokeWidth={1.4} className={styles.arrow} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  )
}

/**
 * A front bodice pattern piece as it lies on the cutting table: the cutting line, the dashed
 * seam allowance, the grain arrow, a dart, notches, button marks and a tailor's chalk cross.
 */
function PatternPiece() {
  return (
    <svg className={styles.piece} viewBox="0 0 420 460" focusable="false">
      <defs>
        <filter id="not-found-chalk">
          <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves={2} result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale={4} />
        </filter>
      </defs>
      <path
        className={styles.cut}
        d="M150 28 L300 60 C292 106 298 158 328 194 L348 432 C262 440 172 442 86 438 L76 172 C104 144 132 92 150 28 Z"
      />
      <path
        className={styles.seam}
        d="M156 46 L284 73 C278 116 284 164 312 200 L330 418 C252 425 174 427 101 423 L92 178 C118 152 142 104 156 46 Z"
      />
      <path className={styles.mark} d="M206 148 V376" />
      <path className={styles.mark} d="M198 162 206 146 214 162M198 362 206 378 214 362" />
      <path className={styles.dart} d="M244 214 249 382 254 214" />
      <path className={styles.notch} d="M336 300 324 301M332 330 320 331M84 300 96 300M302 104 290 106" />
      <circle className={styles.mark} cx="116" cy="230" r="6" />
      <circle className={styles.mark} cx="116" cy="300" r="6" />
      <circle className={styles.mark} cx="116" cy="370" r="6" />
      <path className={styles.chalk} d="M270 252 C282 263 296 277 308 290" filter="url(#not-found-chalk)" />
      <path className={styles.chalk} d="M308 250 C296 263 282 278 270 292" filter="url(#not-found-chalk)" />
    </svg>
  )
}
