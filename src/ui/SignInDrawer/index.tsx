'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react'
import { latestOrderAction } from '@/app/actions/auth'
import type { LatestOrderNote } from '@/lib/latest-order'
import { safeReturnPath } from '@/lib/sign-in'
import { useBrand, useWording } from '@/ui/Brand'
import { Button } from '@/ui/Button'
import { Drawer } from '@/ui/Drawer'
import { Icon } from '@/ui/Icon'
import { SignInForm, type SignInStep, type SignInSuccess } from '@/ui/SignInForm'
import { useShopChoices } from '@/ui/ShopChoices'
import { confirmedInPlace, toast } from '@/ui/Toast'
import { GuestOrderNote, NewCustomerNote, SignInTerms } from '@/ui/SignInForm/notes'
import { useWhenMoved } from '@/ui/useWhenMoved'
import styles from './SignInDrawer.module.css'

export interface SignInDrawerProps {
  open: boolean
  onClose: () => void
  /**
   * Where to go once signed in. Without it the drawer stays open and says "You are signed in".
   * When it is a checkout path ("/checkout"), "Continue as a guest" goes there too.
   */
  next?: string
  /** The customer's first name once known (the header passes it after signing in), for "Welcome back, Ananya". */
  firstName?: string | null
  /** Where focus goes on closing if the control that opened the drawer has gone (see Drawer). */
  returnFocusRef?: RefObject<HTMLElement | null>
}

/**
 * The SignIn board: "Sign in or create an account" in a drawer from the right (a full-width
 * sheet on phones). The first step shows who an account is for and how to track a
 * guest order; the footer offers "Continue as a guest" and the terms. Signing in without `next`
 * ends on "You are signed in" with the way to the account; with `next` the drawer closes and the
 * page moves there.
 */
export function SignInDrawer({ open, onClose, next, firstName, returnFocusRef }: SignInDrawerProps) {
  const brand = useBrand()
  const words = useWording().signIn
  const [step, setStep] = useState<SignInStep>('address')
  const [done, setDone] = useState<SignInSuccess | null>(null)
  const [latest, setLatest] = useState<LatestOrderNote | null>(null)
  const [wasOpen, setWasOpen] = useState(open)
  const doneRef = useRef<HTMLDivElement>(null)

  // Opening again after a sign-in (the customer has since signed out) starts from the beginning.
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open && done) {
      setDone(null)
      setLatest(null)
      setStep('address')
    }
  }

  // Back, with the drawer open, leads to another page.
  useWhenMoved(usePathname(), onClose)

  const returnPath = next ? safeReturnPath(next) : null
  // Without guest orders (Settings, Policies) the way on is closing the drawer, back to the shop.
  const { guests } = useShopChoices()
  const guestPath = guests && returnPath?.startsWith('/checkout') ? returnPath : null

  useEffect(() => {
    if (done) doneRef.current?.focus()
  }, [done])

  const onSuccess = useCallback(
    (result: SignInSuccess) => {
      if (returnPath) {
        onClose()
        // On the page it was opened from, only a line or two change.
        if (window.location.pathname === returnPath.split(/[?#]/)[0]) toast({ message: 'You are signed in' })
        return
      }
      setDone(result)
      confirmedInPlace({ message: 'You are signed in', action: { label: 'Go to your account', href: '/account' } })
      // A returning customer sees their newest order under the welcome, as on the SignIn board.
      if (!result.isNewCustomer) {
        latestOrderAction()
          .then(setLatest)
          .catch(() => setLatest(null))
      }
    },
    [returnPath, onClose],
  )

  /** A link inside the drawer leads to another page: close the drawer as the page changes. */
  function closeOnNavigate() {
    onClose()
  }

  function continueAsGuest(event: MouseEvent<HTMLAnchorElement>) {
    // Already on the checkout page (the drawer was opened from it): just close.
    if (guestPath && window.location.pathname === guestPath.split(/[?#]/)[0]) event.preventDefault()
    onClose()
  }

  const footer = done ? undefined : (
    <>
      {guestPath ? (
        <Link href={guestPath} className={styles.guest} onClick={continueAsGuest}>
          Continue as a guest
        </Link>
      ) : (
        <button type="button" className={styles.guest} onClick={onClose}>
          {guests ? 'Continue as a guest' : 'Continue shopping'}
        </button>
      )}
      <SignInTerms onNavigate={closeOnNavigate} />
    </>
  )

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={done ? 'You are signed in' : words.heading}
      footer={footer}
      bodyClassName={styles.body}
      footerClassName={styles.footer}
      returnFocusRef={returnFocusRef}
    >
      {done ? (
        <div className={styles.done}>
          <div ref={doneRef} tabIndex={-1} role="status" className={styles.welcome}>
            <Icon name="check-circle" size={22} className={styles.welcomeIcon} />
            <p>
              {done.isNewCustomer
                ? `Welcome to ${brand.name}. Your account is ready, and your bag and wishlist are saved to it.`
                : `Welcome back${firstName ? `, ${firstName}` : ''}. Your bag and wishlist are saved to your account.`}
            </p>
          </div>
          <Button href="/account" size="lg" fullWidth onClick={closeOnNavigate}>
            Go to your account
          </Button>
          <button type="button" className={styles.textButton} onClick={onClose}>
            Continue shopping
          </button>
          {latest ? (
            <section aria-labelledby="sign-in-latest-order" className={styles.latest}>
              <h3 id="sign-in-latest-order" className={styles.latestTitle}>
                Your latest order
              </h3>
              <p className={styles.latestItem}>{latest.item}</p>
              <p className={styles.latestMeta}>{latest.meta}</p>
              <Link href={latest.href} className={styles.latestLink} onClick={closeOnNavigate}>
                {latest.linkLabel}
              </Link>
            </section>
          ) : null}
        </div>
      ) : (
        <div className={styles.content}>
          <SignInForm variant="drawer" next={returnPath ?? undefined} onSuccess={onSuccess} onStepChange={setStep} />
          {step === 'address' ? (
            <>
              <NewCustomerNote storeName={brand.name} words={words} />
              <GuestOrderNote onNavigate={closeOnNavigate} />
            </>
          ) : null}
        </div>
      )}
    </Drawer>
  )
}
