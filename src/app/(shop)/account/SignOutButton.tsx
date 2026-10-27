'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { signOutAction } from '@/app/actions/auth'

/** "Sign out": ends the session on the server, then leaves the account for the shop. */
export function SignOutButton({ className }: { className?: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  return (
    <button
      type="button"
      className={className}
      aria-disabled={pending || undefined}
      onClick={() => {
        if (pending) return
        startTransition(async () => {
          await signOutAction()
          router.replace('/')
        })
      }}
    >
      {pending ? 'Signing out' : 'Sign out'}
    </button>
  )
}
