'use client'

import { useState } from 'react'
import { Button } from '@/ui/Button'
import { SignInDrawer } from '@/ui/SignInDrawer'
import { SignInLink } from '@/ui/SignInDrawer/SignInLink'
import styles from './sign-in.module.css'

/** Opens the drawer as the header does, or as checkout does (with `next="/checkout"`). */
export function SignInDrawerDemo() {
  const [next, setNext] = useState<string | undefined>(undefined)
  const [open, setOpen] = useState(false)

  return (
    <div className={styles.actions}>
      <Button
        aria-haspopup="dialog"
        onClick={() => {
          setNext(undefined)
          setOpen(true)
        }}
      >
        Open as the header does
      </Button>
      <Button
        variant="secondary"
        aria-haspopup="dialog"
        onClick={() => {
          setNext('/checkout')
          setOpen(true)
        }}
      >
        Open as checkout does
      </Button>
      <SignInDrawer key={next ?? 'header'} open={open} onClose={() => setOpen(false)} next={next} />
    </div>
  )
}

/** The checkout's "Have an account? Sign in": a link to /sign-in that opens the drawer once the page is interactive. */
export function SignInLinkDemo() {
  return (
    <p className={styles.prompt}>
      Have an account? <SignInLink next="/checkout" />
    </p>
  )
}
