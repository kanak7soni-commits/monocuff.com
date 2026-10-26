'use server'

import { refresh } from 'next/cache'
import { sendCode, signInWithPassword, verifyCode, type SendCodeResult, type VerifyResult } from '@/server/auth'
import { signOut } from '@/server/session'

export async function sendCodeAction(mobile: string): Promise<SendCodeResult> {
  return sendCode(mobile)
}

export async function verifyCodeAction(mobile: string, code: string): Promise<VerifyResult> {
  const result = await verifyCode(mobile, code)
  if (result.ok) refresh()
  return result
}

export async function passwordSignInAction(email: string, password: string): Promise<VerifyResult> {
  const result = await signInWithPassword(email, password)
  if (result.ok) refresh()
  return result
}

export async function signOutAction(): Promise<void> {
  await signOut()
  refresh()
}
