'use client'

import Link from 'next/link'

/**
 * Header account control. Signed out it opens the sign-in drawer; signed in it links to the
 * account. Provisional version: the sign-in wave replaces the body, keeping these props.
 */
export function AccountButton({ signedIn }: { signedIn: boolean; firstName?: string | null }) {
  return <Link href={signedIn ? '/account' : '/sign-in'}>Account</Link>
}
