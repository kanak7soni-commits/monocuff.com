'use client'

import Link from 'next/link'
import { useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { shopAnswers } from '@/ui/shop-answers'
import { useShopPathname } from '@/ui/SideSwitch/side'
import { toast } from '@/ui/Toast'
import styles from './AccountButton.module.css'

/*
 * The sign-in drawer (and the form inside it) is fetched only when it is about to be used, so
 * the header does not send it with every page: the request starts when a pointer reaches the
 * button or the button takes focus, and the drawer opens as soon as it has arrived.
 */
const loadSignInDrawer = () => import('@/ui/SignInDrawer').then((module) => module.SignInDrawer)
function prepareSignInDrawer() {
  // Should it not arrive, it is asked for again when the button is pressed.
  loadSignInDrawer().catch(() => {})
}

export interface AccountButtonProps {
  signedIn: boolean
  /** The signed-in customer's first name, for screen readers ("Account, signed in as Ananya") and the drawer's welcome. */
  firstName?: string | null
}

/**
 * The header's "Account". Signed out it is a button that opens the sign-in drawer; signed in it
 * links to the account. Both look exactly like the placeholder link the header shows while the
 * signed-in state streams in, so nothing moves. When the customer signs in inside the drawer, the
 * drawer stays open to say so while the button turns into the link beneath it.
 */
export function AccountButton({ signedIn, firstName }: AccountButtonProps) {
  const [open, setOpen] = useState(false)
  // The drawer is mounted on first use and then kept, so its steps survive closing and reopening.
  const [SignInDrawer, setSignInDrawer] = useState<Awaited<ReturnType<typeof loadSignInDrawer>> | null>(null)
  const linkRef = useRef<HTMLAnchorElement>(null)
  // In the account the link is marked as the current place, with the thread's underline (Account board).
  // Only once hydrated: on an address with a dynamic segment (/account/orders/SF-0396) the server
  // renders the header without the path, so marking it earlier would not match.
  const pathname = useShopPathname()
  const hydrated = useSyncExternalStore(subscribeNothing, () => true, () => false)
  const inAccount = !hydrated ? undefined : pathname === '/account' ? 'page' : pathname?.startsWith('/account/') ? 'true' : undefined

  /** Opens the drawer. When it cannot be loaded the page stays as it is, with what the customer has chosen on it. */
  async function openDrawer() {
    try {
      const loaded = await loadSignInDrawer()
      setSignInDrawer(() => loaded)
      setOpen(true)
    } catch {
      // With the shop there, the drawer's file is gone: the website was updated after this page was opened.
      if (await shopAnswers()) window.location.assign(`/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)
      else toast({ message: 'We could not open the sign-in form. Please check your internet connection and try again.', tone: 'info' })
    }
  }

  return (
    <>
      {signedIn ? (
        <Link
          ref={linkRef}
          href="/account"
          className={styles.account}
          aria-current={inAccount}
          aria-label={firstName ? `Account, signed in as ${firstName}` : undefined}
        >
          Account
        </Link>
      ) : (
        <button
          type="button"
          className={styles.account}
          aria-haspopup="dialog"
          aria-expanded={open}
          onPointerEnter={prepareSignInDrawer}
          onFocus={prepareSignInDrawer}
          onClick={() => void openDrawer()}
        >
          Account
        </button>
      )}
      {/* Rendered at the end of the page, not inside the header, so the header's own link and
          button styles do not reach the drawer's contents. Mounted only after a press, in the browser. */}
      {SignInDrawer
        ? createPortal(<SignInDrawer open={open} onClose={() => setOpen(false)} firstName={firstName} returnFocusRef={linkRef} />, document.body)
        : null}
    </>
  )
}

function subscribeNothing() {
  return () => {}
}
