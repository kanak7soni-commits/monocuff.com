'use server'

import { refresh } from 'next/cache'
import type { LatestOrderNote } from '@/lib/latest-order'
import { sendCode, sendEmailCode, verifyCode, verifyEmailCode, type SendCodeResult, type VerifyResult } from '@/server/auth'
import { getLatestOrderNote } from '@/server/latest-order'
import { signOut } from '@/server/session'

/** Sends a one-time sign-in code to a mobile number (`mobile`) or an email address (`email`). */
export async function sendCodeAction(by: 'mobile' | 'email', to: string): Promise<SendCodeResult> {
  return by === 'email' ? sendEmailCode(to) : sendCode(to)
}

export async function verifyCodeAction(by: 'mobile' | 'email', to: string, code: string): Promise<VerifyResult> {
  const result = await (by === 'email' ? verifyEmailCode(to, code) : verifyCode(to, code))
  if (result.ok) refresh()
  return result
}

/** "Your latest order" for the drawer's "You are signed in" (SignIn board); null when signed out or without orders. */
export async function latestOrderAction(): Promise<LatestOrderNote | null> {
  return getLatestOrderNote()
}

export async function signOutAction(): Promise<void> {
  await signOut()
  refresh()
}
