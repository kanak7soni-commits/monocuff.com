'use client'

import Link from 'next/link'
import { signInHref } from '@/lib/sign-in'
import { startSignInWith, type SignInStart } from '@/ui/SignInForm/start'

/** "Create an account": the sign-in page, with the order's mobile number or email address filled in. */
export function CreateAccountLink({ way, address, className }: SignInStart & { className?: string }) {
  return (
    <Link href={signInHref()} className={className} onNavigate={() => startSignInWith({ way, address })}>
      Create an account
    </Link>
  )
}
