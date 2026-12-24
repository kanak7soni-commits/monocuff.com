'use client'

import { unsubscribeAction } from '@/app/actions/subscriptions'
import { Button } from '@/ui/Button'
import { Notice } from '@/ui/Notice'
import { useFormAnswer } from '@/ui/useFormAnswer'
import styles from './unsubscribe.module.css'

const lost = (reload: boolean) => ({ ok: false, message: `We could not unsubscribe you. Please ${reload ? 'reload the page' : 'check your internet connection'} and try again.` })

/** One button. The address is shown in part, as anyone the email was forwarded to can open the link. */
export function UnsubscribeForm({ link, email }: { link: string; email: string }) {
  const { state: result, pending, form } = useFormAnswer(unsubscribeAction, lost)
  if (result?.ok)
    return (
      <>
        <Notice tone="success" title="You have been unsubscribed.">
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
