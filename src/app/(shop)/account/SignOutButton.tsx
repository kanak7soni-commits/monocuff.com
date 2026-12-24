'use client'

import { useTransition } from 'react'
import { signOutAction } from '@/app/actions/auth'
import { oldPage } from '@/ui/old-page'
import { toast } from '@/ui/Toast'

/**
 * "Sign out": ends the session on the server, then opens the shop's home page anew. A full load, not a
 * move within the shop: the router keeps visited pages in the document, and on a shared computer the
 * next customer must find nothing of the last one's (a checkout's address, a mobile number).
 */
export function SignOutButton({ className }: { className?: string }) {
  const [pending, startTransition] = useTransition()
  return (
    <button
      type="button"
      className={className}
      aria-disabled={pending || undefined}
      onClick={() => {
        if (pending) return
        startTransition(async () => {
          try {
            await signOutAction()
          } catch (error) {
            toast({ message: oldPage(error) ?? 'We could not sign you out. Please check your internet connection and try again.', tone: 'info' })
            return
          }
          window.location.replace('/')
        })
      }}
    >
      {pending ? 'Signing out' : 'Sign out'}
    </button>
  )
}
