import Link from 'next/link'
import { useId } from 'react'
import type { WordingSettings } from '@/lib/site/wording'
import { InlineText } from '@/ui/ContentPage/InlineText'
import { Typeset } from '@/ui/Typeset'
import styles from './notes.module.css'

/*
 * The notes around the sign-in form, shared by the drawer and the /sign-in page. No state, so
 * they render on the server on the page and inside the drawer on the client.
 */

/** The legal pages the terms line links to (src/content/legal.ts). */
export const SIGN_IN_TERMS_LINKS = {
  terms: { href: '/legal/terms', label: 'Terms of sale' },
  privacy: { href: '/legal/privacy', label: 'Privacy policy' },
} as const

interface NoteProps {
  /** 3 inside the drawer (its title is an h2), 2 on the page. */
  headingLevel?: 2 | 3
  /** Called when a link inside is followed, so a drawer can close. */
  onNavigate?: () => void
  className?: string
}

/** "New to Stitchford?": how an account is created, and what it is for. `storeName` is the store's name now (Settings, Store details), `words` the owner's (Site, Standard wording). */
export function NewCustomerNote({ headingLevel = 3, className, storeName, words }: NoteProps & { storeName: string; words: WordingSettings['signIn'] }) {
  const id = useId()
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  if (!words.text && !words.benefits.length) return null
  return (
    <section aria-labelledby={id} className={className ? `${styles.note} ${className}` : styles.note}>
      <Heading id={id} className={styles.title}>
        New to {storeName}?
      </Heading>
      {words.text ? (
        <p className={styles.text}>
          <InlineText text={words.text} />
        </p>
      ) : null}
      {words.benefits.length ? (
        <ul className={styles.benefits}>
          {words.benefits.map((benefit, index) => (
            <li key={index}>
              <Typeset text={benefit} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

/** "Ordered as a guest?" with the way to track an order without an account. */
export function GuestOrderNote({ headingLevel = 3, onNavigate, className }: NoteProps) {
  const id = useId()
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <section aria-labelledby={id} className={className ? `${styles.note} ${styles.guest} ${className}` : `${styles.note} ${styles.guest}`}>
      <Heading id={id} className={styles.title}>
        Ordered as a guest?
      </Heading>
      <p className={styles.text}>Use the order number from your confirmation email.</p>
      <Link href="/track" className={styles.link} onClick={onNavigate}>
        Track an order
      </Link>
    </section>
  )
}

/** "By continuing, you agree to our Terms of sale and Privacy policy." */
export function SignInTerms({ onNavigate, className }: Omit<NoteProps, 'headingLevel'>) {
  const { terms, privacy } = SIGN_IN_TERMS_LINKS
  return (
    <p className={className ? `${styles.terms} ${className}` : styles.terms}>
      By continuing, you agree to our{' '}
      <Link href={terms.href} onClick={onNavigate}>
        {terms.label}
      </Link>{' '}
      and{' '}
      <Link href={privacy.href} onClick={onNavigate}>
        {privacy.label}
      </Link>
      .
    </p>
  )
}
