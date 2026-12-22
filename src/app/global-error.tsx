'use client'

import { useEffect } from 'react'
import { pageTitle } from '@/lib/metadata'
import { settingsWithFacts } from '@/lib/site/facts'
import { brandOf } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'
import { lastKnownBrand } from '@/ui/Brand'
import { Button } from '@/ui/Button'
import { InlineText } from '@/ui/ContentPage/InlineText'
import { Selvedge } from '@/ui/Selvedge'
import { Typeset } from '@/ui/Typeset'
import { Wordmark } from '@/ui/Wordmark'
import { houseFont, shopFont } from '@/theme/fonts'
import styles from './global-error.module.css'
import './globals.css'

/**
 * Shown when the root layout itself fails. It replaces the whole document, so it brings its own
 * <html>, fonts and styles, and depends on nothing that reads data. The wordmark is a plain link
 * so that going home reloads the page in full. The store's name and the wording are the ones the
 * last page drawn was given (`lastKnownBrand`), or the starting content's before any page has been:
 * the settings themselves may be what could not be read.
 */
function known() {
  const last = lastKnownBrand()
  return last ? { brand: last.brand, words: last.words.error } : { brand: brandOf(startingSettings), words: settingsWithFacts(startingSettings).words.error }
}

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  const digest =
    typeof error === 'object' && error !== null && 'digest' in error && typeof error.digest === 'string' ? error.digest : null
  const { brand, words } = known()

  return (
    <html lang="en-IN" className={`${houseFont.variable} ${shopFont.variable}`}>
      <body className={styles.body}>
        {/* This document replaces the layout's <head> too, so it restates the viewport for phones. */}
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{pageTitle(words.heading, brand.name)}</title>
        <meta name="robots" content="noindex" />
        <Selvedge />
        <header className={styles.header}>
          {/* A full page load, not client navigation: the app has failed at its root. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className={styles.wordmark} aria-label={`${brand.name}, home`}>
            <Wordmark brand={brand} />
          </a>
        </header>
        <main id="main" className={styles.main}>
          <h1 className={styles.title}>
            <Typeset text={words.heading} />
          </h1>
          {words.text ? (
            <p className={styles.text}>
              <InlineText text={words.text} />
            </p>
          ) : null}
          {digest ? (
            <p className={styles.reference}>
              Please quote reference <span className="num">{digest}</span> when you contact us.
            </p>
          ) : null}
          <div className={styles.actions}>
            <Button onClick={() => retry()}>Try again</Button>
          </div>
        </main>
      </body>
    </html>
  )
}
