'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, type FormEvent, type ReactNode } from 'react'
import { setSideAction } from '@/app/actions/subscriptions'
import type { Brand } from '@/lib/site/settings'
import type { Side } from '@/theme/store'
import { Wordmark } from '@/ui/Wordmark'
import { isSideHome, rememberSide, sideFromPath, useShopPathname, useSide } from './side'
import styles from './SideSwitch.module.css'

export { DeferPath, isSideHome, sideFromPath, useShopPathname, useSide, rememberSide, useRememberedSide } from './side'

const SIDES: { side: Side; label: string }[] = [
  { side: 'women', label: 'Women' },
  { side: 'men', label: 'Men' },
]

export interface SideSwitchProps {
  /** `compact`: the desktop header (38 px). `full`: two equal halves, 44 px tall (phone home, menu). */
  variant?: 'compact' | 'full'
  /**
   * Controlled use (the phone menu): the side shown pressed. A choice is remembered and passed to
   * `onChange`, and the page stays where it is. Without `onChange` a choice opens /women or /men.
   */
  value?: Side
  onChange?: (side: Side) => void
  className?: string
}

/**
 * The Women / Men switch: two pressed buttons in a labelled group ("Shop for"). Choosing a side
 * remembers it (setSideAction) and opens that side's home page. Without JavaScript each button
 * is a small GET form, so it still opens /women or /men.
 */
export function SideSwitch({ variant = 'compact', value, onChange, className }: SideSwitchProps) {
  const router = useRouter()
  const pathname = useShopPathname()
  const current = useSide()
  const pressed = value ?? current

  // Browsing a side's pages counts as choosing it: the bare address and neutral pages follow.
  useEffect(() => {
    const fromPath = sideFromPath(pathname)
    if (fromPath && !onChange) rememberSide(fromPath)
  }, [pathname, onChange])

  function choose(side: Side) {
    if (side === pressed) {
      // The side already shown: on any other page it still leads to that side's home, as it does
      // without JavaScript, rather than doing nothing.
      if (!onChange && pathname !== `/${side}`) router.push(`/${side}`)
      return
    }
    rememberSide(side)
    // Kept for the next visit when it arrives; the choice made here stands without it.
    setSideAction(side).catch(() => {})
    if (onChange) onChange(side)
    else router.push(`/${side}`)
  }

  const classes = [styles.switch, styles[variant], className].filter(Boolean).join(' ')

  return (
    <div role="group" aria-label="Shop for" className={classes}>
      {SIDES.map(({ side, label }) =>
        onChange ? (
          <button key={side} type="button" className={styles.button} aria-pressed={pressed === side} onClick={() => choose(side)}>
            {label}
          </button>
        ) : (
          <form
            key={side}
            action={`/${side}`}
            className={styles.cell}
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault()
              choose(side)
            }}
          >
            <button type="submit" className={styles.button} aria-pressed={pressed === side}>
              {label}
            </button>
          </form>
        ),
      )}
    </div>
  )
}

/** The phone switch under the header, shown on the two side home pages only (as on the MHome board). */
export function HomeSideSwitch({ className }: { className?: string }) {
  const pathname = useShopPathname()
  if (!isSideHome(pathname)) return null
  return <SideSwitch variant="full" className={className} />
}

/** The wordmark, linking to the home page of the side being browsed. `brand` is the store's name, wordmark and logo now (Settings, Store details). */
export function SideHomeLink({ brand, className, children }: { brand: Brand; className?: string; children?: ReactNode }) {
  const side = useSide()
  return (
    <Link href={`/${side}`} aria-label={`${brand.name}, home`} className={className}>
      {children ?? <Wordmark brand={brand} />}
    </Link>
  )
}
