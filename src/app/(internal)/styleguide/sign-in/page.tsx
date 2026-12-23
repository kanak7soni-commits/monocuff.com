import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Selvedge } from '@/ui/Selvedge'
import { SignInDrawerDemo, SignInLinkDemo } from './Demo'
import styles from './sign-in.module.css'

export const metadata: Metadata = {
  title: { absolute: 'Sign-in drawer' },
  robots: { index: false, follow: false },
}

/**
 * Internal reference for the sign-in drawer at any width (the header opens it only from
 * 1080 px), including the way checkout opens it. Not served in production.
 */
export default function SignInStyleguidePage() {
  if (process.env.NODE_ENV === 'production') notFound()

  return (
    <>
      <Selvedge />
      <main className={styles.page}>
        <h1 className={styles.title}>Sign-in drawer</h1>
        <p className={styles.lede}>
          The header&rsquo;s Account button opens the drawer on its own; checkout opens it with a return to checkout, where
          &ldquo;Continue as a guest&rdquo; leads back to checkout. The page version is at /sign-in.
        </p>
        <SignInDrawerDemo />
        <h2 className={styles.subtitle}>Sign in from checkout</h2>
        <SignInLinkDemo />
      </main>
    </>
  )
}
