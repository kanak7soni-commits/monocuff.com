import Form from 'next/form'
import Link from 'next/link'
import { notFoundLinks, type ShopScope } from '@/lib/sides'
import { getCategories } from '@/server/catalog'
import { getShopScope } from '@/server/site/sides'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { PatternPaper } from '@/ui/PatternPaper'
import styles from './NotFoundBody.module.css'

export interface NotFoundBodyProps {
  className?: string
  /** The shop's scope; the live one when left out (the office's preview passes another). */
  scope?: ShopScope
}

/** The 404's four links: New in and the first category with items. */
async function helpfulLinks(scope: ShopScope) {
  const categories = await getCategories(scope.only ?? 'men', scope)
  const first = categories.find((c) => c.count > 0) ?? categories[0] ?? null
  return notFoundLinks(scope, first)
}

/**
 * The body of the 404 page: a drawing on marker paper (illustration only, no text on it: a shirt's
 * collar pieces and a loose button), "We can’t find that page" with the voice's line
 * (design/brand/voice.md: every shirt is still here), a site search and four helpful links.
 * Self-contained, so it can sit between any header and footer; the page supplies `<main>`.
 */
export async function NotFoundBody({ className, scope: given }: NotFoundBodyProps) {
  const scope = given ?? (await getShopScope())
  const links = await helpfulLinks(scope)
  return (
    <div className={className ? `${styles.body} ${className}` : styles.body}>
      <div className={styles.figure} aria-hidden="true">
        <PatternPaper className={styles.paper}>
          <CollarPieces />
        </PatternPaper>
      </div>

      <div className={styles.text}>
        <div className={styles.heading}>
          <h1 className={styles.title}>We can’t find that page</h1>
          <p className={styles.lede}>The link may be out of date, or the page may have moved. Every shirt is still here.</p>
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
 * A shirt's collar as it lies on the cutting table: the collar and its band, cut out, with their
 * dashed seam allowances, grain lines, notches at the centre back and the band's buttonhole and
 * button marks, and a loose four-hole button beside them, its thread still through it. Every line is
 * ink or pencil; the thread is the madras green the cuff button is sewn with (design/brand/motifs.md).
 */
function CollarPieces() {
  return (
    <svg className={styles.piece} viewBox="0 0 420 460" focusable="false">
      <path className={styles.cut} d="M48 74 C140 52 280 52 372 74 L398 150 C296 178 124 178 22 150 Z" />
      <path className={styles.seam} d="M58 86 C146 66 274 66 362 86 L382 142 C292 166 128 166 38 142 Z" />
      <path className={styles.cut} d="M58 230 C140 214 280 214 362 230 C378 233 384 246 376 258 C280 276 140 276 44 258 C36 246 42 233 58 230 Z" />
      <path className={styles.seam} d="M66 240 C146 226 274 226 354 240 C364 242 368 249 363 256 C274 270 146 270 57 256 C52 249 56 242 66 240 Z" />
      {/* Grain lines along each piece. */}
      <path className={styles.mark} d="M150 118 L270 118 M158 112 L150 118 L158 124 M262 112 L270 118 L262 124" />
      <path className={styles.mark} d="M168 248 L252 248 M176 243 L168 248 L176 253 M244 243 L252 248 L244 253" />
      {/* Notches at the centre back, the buttonhole and the button mark on the band. */}
      <path className={styles.notch} d="M210 57 L210 67 M210 219 L210 229" />
      <path className={styles.mark} d="M328 248 L350 248 M328 244 L328 252 M350 244 L350 252" />
      <circle className={styles.mark} cx="74" cy="248" r="5" />
      <path className={styles.mark} d="M70.5 244.5 L77.5 251.5 M77.5 244.5 L70.5 251.5" />
      {/* The loose button, its thread through two holes and trailing away. */}
      <circle className={styles.button} cx="286" cy="370" r="36" />
      <circle className={styles.rim} cx="286" cy="370" r="28" />
      <circle className={styles.hole} cx="276.5" cy="360.5" r="4.2" />
      <circle className={styles.hole} cx="295.5" cy="360.5" r="4.2" />
      <circle className={styles.hole} cx="276.5" cy="379.5" r="4.2" />
      <circle className={styles.hole} cx="295.5" cy="379.5" r="4.2" />
      <path className={styles.thread} d="M276.5 360.5 L276.5 379.5 C254 404 220 412 204 393 C189 375 166 381 158 405" />
    </svg>
  )
}
