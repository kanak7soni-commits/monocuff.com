'use client'

import { useState, type FormEvent, type ReactNode } from 'react'
import { shopAnswers } from '@/ui/shop-answers'
import { toast } from '@/ui/Toast'

export interface SignOutFormProps {
  /** Where the form posts to. */
  action: string
  className?: string
  /** The button's class. */
  buttonClassName?: string
  children: ReactNode
}

/**
 * A plain form post, so it works before the page is interactive. From then on the shop is asked first whether it
 * answers: without a connection the browser would put its own error page in place of the office, and nothing would
 * say that whoever leaves this computer is still signed in.
 */
export function SignOutForm({ action, className, buttonClassName, children }: SignOutFormProps) {
  const [asking, setAsking] = useState(false)

  async function signOut(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (asking) return
    const form = event.currentTarget
    setAsking(true)
    const answers = await shopAnswers()
    setAsking(false)
    if (answers) form.submit()
    else toast({ message: 'We could not sign you out. Please check your internet connection and try again.', tone: 'info' })
  }

  return (
    <form method="post" action={action} onSubmit={signOut} className={className}>
      <button type="submit" className={buttonClassName} aria-disabled={asking || undefined}>
        {children}
      </button>
    </form>
  )
}
