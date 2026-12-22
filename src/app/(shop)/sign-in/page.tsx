import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { pageMetadata } from '@/lib/metadata'
import { DEFAULT_RETURN_PATH, safeReturnPath } from '@/lib/sign-in'
import { getSignedInUser } from '@/server/session'
import { getSettings } from '@/server/site'
import { SignInForm } from '@/ui/SignInForm'
import { GuestOrderNote, NewCustomerNote, SignInTerms } from '@/ui/SignInForm/notes'
import { Typeset } from '@/ui/Typeset'
import styles from './sign-in.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const { store } = await getSettings()
  return pageMetadata({
    title: 'Sign in',
    description: `Sign in to ${store.name} or create an account to track orders and returns and keep your wishlist.`,
    path: '/sign-in',
    noIndex: true,
    store,
  })
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * The sign-in page: the SignIn drawer's content laid out on a page, for phones (the menu links
 * here), for links from other pages (/sign-in?next=/checkout) and for visits without JavaScript.
 *
 * The page itself, form included, is static, so it appears and can be used at once. What depends
 * on the request streams in: the signed-in check (a signed-in visitor goes straight on to `next`)
 * and where "Continue as a guest" leads. The form reads `next` from the address when it signs the
 * customer in. `next` must be a path on this site; anything else, and no `next` at all, returns to
 * the account.
 */
export default async function SignInPage({ searchParams }: { searchParams: SearchParams }) {
  const next = searchParams.then((params) => safeReturnPath(params.next))
  const {
    store,
    policies: { guestOn },
    words: { signIn: words },
  } = await getSettings()

  return (
    <div className={styles.page}>
      {/* Without JavaScript the form cannot send a code: say so instead of showing it. */}
      <noscript>
        <style>{'[data-sign-in-form]{display:none}'}</style>
      </noscript>

      <h1 className={styles.title}>
        <Typeset text={words.heading} />
      </h1>

      <div className={styles.layout}>
        <div className={styles.main}>
          <noscript>
            <p className={styles.noscript}>To sign in, please enable JavaScript in your browser and reload this page.</p>
          </noscript>
          {/* In the static shell, so it can be used the moment the page is ready; it reads ?next= itself. */}
          <SignInForm variant="page" />
          <Suspense fallback={null}>
            <SendOnIfSignedIn next={next} />
          </Suspense>
        </div>

        <aside className={styles.aside} aria-label="About accounts">
          <NewCustomerNote headingLevel={2} storeName={store.name} words={words} />
          <GuestOrderNote headingLevel={2} />
        </aside>

        <div className={styles.foot}>
          {guestOn ? (
            <Suspense fallback={<GuestLink href="/" />}>
              <GuestLinkFor next={next} />
            </Suspense>
          ) : (
            <GuestLink href="/">Continue shopping</GuestLink>
          )}
          <SignInTerms />
        </div>
      </div>
    </div>
  )
}

/** A visitor who is already signed in is sent straight on to `next`. */
async function SendOnIfSignedIn({ next }: { next: Promise<string> }) {
  const [user, path] = await Promise.all([getSignedInUser(), next])
  if (user) redirect(path)
  return null
}

/** "Continue as a guest" goes back where the visitor was heading, unless that needs an account. */
async function GuestLinkFor({ next }: { next: Promise<string> }) {
  const path = await next
  const needsAccount = path === DEFAULT_RETURN_PATH || path.startsWith(`${DEFAULT_RETURN_PATH}/`)
  return <GuestLink href={needsAccount ? '/' : path} />
}

function GuestLink({ href, children = 'Continue as a guest' }: { href: string; children?: string }) {
  return (
    <Link href={href} className={styles.guest}>
      {children}
    </Link>
  )
}
