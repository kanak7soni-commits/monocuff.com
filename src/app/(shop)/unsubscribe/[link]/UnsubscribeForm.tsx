'use client'

import { useEffect, useRef } from 'react'
import { unsubscribeAction } from '@/app/actions/subscriptions'
import { Button } from '@/ui/Button'
import { Notice } from '@/ui/Notice'
import { sayAloud } from '@/ui/say-aloud'
import { isNowhere } from '@/ui/still-there'
import { useFormAnswer } from '@/ui/useFormAnswer'
import styles from './unsubscribe.module.css'

const lost = (reload: boolean) => ({ ok: false, message: `We could not unsubscribe you. Please ${reload ? 'reload the page' : 'check your internet connection'} and try again.` })

/** One button. The address is shown in part, as anyone the email was forwarded to can open the link. */
export function UnsubscribeForm({ link, email }: { link: string; email: string }) {
  const { state: result, pending, form } = useFormAnswer(unsubscribeAction, lost)
  const done = useRef<HTMLDivElement>(null)
  const told = useRef(result)
  // The answer takes the place of the button that had the focus. Once: Back to this page leaves the focus on the link that was followed.
  useEffect(() => {
    if (told.current === result) return
    told.current = result
    if (!result?.ok) return
    if (isNowhere()) done.current?.focus()
    else sayAloud('You have been unsubscribed.')
  }, [result])

  if (result?.ok)
    return (
      <>
        <Notice focusRef={done} tone="success" title="You have been unsubscribed.">
          {email} will no longer receive our newsletter. We will still write to you about your orders.
        </Notice>
        <p className={styles.after}>
          <Button href="/" variant="secondary">
            Continue shopping
          </Button>
        </p>
      </>
    )
  return (
    <form {...form} className={styles.form}>
      <input type="hidden" name="link" value={link} />
      <p className={styles.text}>If you unsubscribe, {email} will no longer receive our newsletter about new arrivals, collections and offers. We will still write to you about your orders.</p>
      {result ? <Notice tone="error">{result.message}</Notice> : null}
      <Button type="submit" loading={pending} loadingLabel="Unsubscribing">
        Unsubscribe
      </Button>
    </form>
  )
}
