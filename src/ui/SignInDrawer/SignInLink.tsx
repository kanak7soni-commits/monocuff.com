'use client'

import Link from 'next/link'
import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { signInHref } from '@/lib/sign-in'
import { SignInDrawer } from './index'
import styles from './SignInDrawer.module.css'

export interface SignInLinkProps {
  /** Where the customer returns once signed in, and where "Continue as a guest" leads ("/checkout"). */
  next: string
  /** The visible words; "Sign in" by default. */
  children?: ReactNode
  className?: string
}

const subscribe = () => () => {}

/**
 * "Sign in" for a page the customer should not lose, such as checkout ("Have an account? Sign
 * in"). Until the page is interactive, and without JavaScript, it is a link to the sign-in page
 * that returns to `next`; once interactive it is a button that opens the sign-in drawer over the
 * page, so nothing typed so far is lost. Drawn as an underlined text link in both forms.
 */
export function SignInLink({ next, children = 'Sign in', className }: SignInLinkProps) {
  const interactive = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  const [open, setOpen] = useState(false)
  // The drawer is mounted on first use and kept, so a half-finished sign-in survives closing.
  const [used, setUsed] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const classes = className ? `${styles.signInLink} ${className}` : styles.signInLink

  if (!interactive) {
    return (
      <Link href={signInHref(next)} className={classes}>
        {children}
      </Link>
    )
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={classes}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setUsed(true)
          setOpen(true)
        }}
      >
        {children}
      </button>
      {used
        ? createPortal(
            <SignInDrawer open={open} onClose={() => setOpen(false)} next={next} returnFocusRef={buttonRef} />,
            document.body,
          )
        : null}
    </>
  )
}
