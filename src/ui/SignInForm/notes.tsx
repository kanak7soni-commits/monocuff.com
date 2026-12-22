import Link from 'next/link'
import { useId } from 'react'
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

/** The benefits of an account, as on the SignIn board. */
export const ACCOUNT_BENEFITS = ['Track orders and returns', 'Keep your wishlist on every device', 'Check out faster'] as const

interface NoteProps {
  /** 3 inside the drawer (its title is an h2), 2 on the page. */
  headingLevel?: 2 | 3
  /** Called when a link inside is followed, so a drawer can close. */
  onNavigate?: () => void
  className?: string
}

/** "New to Stitchford?": how an account is created, and what it is for. `storeName` is the store's name now (Settings, Store details). */
export function NewCustomerNote({ headingLevel = 3, className, storeName }: NoteProps & { storeName: string }) {
  const id = useId()
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <section aria-labelledby={id} className={className ? `${styles.note} ${className}` : styles.note}>
      <Heading id={id} className={styles.title}>
        New to {storeName}?
      </Heading>
      <p className={styles.text}>We will create your account when you confirm your mobile number. With an account you can:</p>
      <ul className={styles.benefits}>
        {ACCOUNT_BENEFITS.map((benefit) => (
          <li key={benefit}>{benefit}</li>
        ))}
      </ul>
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
