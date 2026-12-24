'use client'

import { useState } from 'react'
import { setOrderWhatsappAction } from '@/app/actions/order-updates'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { useSending } from '@/ui/useSending'
import styles from './order.module.css'

/**
 * For an order placed without WhatsApp updates: the offer to send the tracking number and the
 * delivery code there instead of by SMS, or as well as by email while no SMS is sent
 * (setOrderWhatsappAction), answered in place. Once the order is `dispatched` they have been sent,
 * and the updates still to come are offered.
 */
export function WhatsappUpdates({ orderNumber, mobile, dispatched, codeUsed, sms }: { orderNumber: string; mobile: string; dispatched: boolean; codeUsed: boolean; sms: boolean }) {
  const [done, setDone] = useState(false)
  const sent = dispatched ? 'further delivery updates' : codeUsed ? 'your tracking number and delivery code' : 'your tracking number'
  const [error, setError] = useState<string | null>(null)
  const [pending, startSending] = useSending()

  function turnOn() {
    setError(null)
    startSending(async () => {
      const result = await setOrderWhatsappAction(orderNumber, true).catch((error: unknown) => ({
        ok: false as const,
        message: oldPage(error) ?? 'We could not update your preference. Please try again.',
      }))
      if (result.ok) setDone(true)
      else setError(result.message)
    })
  }

  return (
    <section aria-labelledby="whatsapp-h" className={styles.whatsapp}>
      <Icon name="whatsapp" size={20} className={styles.whatsappIcon} />
      <div className={styles.whatsappBody}>
        <h2 id="whatsapp-h" className={styles.smallHeading}>
          Delivery updates on WhatsApp
        </h2>
        <p role="status" className={styles.muted}>
          {done
            ? `We will send ${sent} to ${mobile} on WhatsApp.`
            : sms
              ? `We will send ${sent} to ${mobile} by SMS. You can choose to receive updates on WhatsApp instead.`
              : `You can also receive ${sent} on WhatsApp at ${mobile}.`}
        </p>
        {error ? (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        ) : null}
        {done ? null : (
          <Button variant="secondary" onClick={turnOn} loading={pending} loadingLabel="Saving" className={styles.whatsappButton}>
            Send updates on WhatsApp
          </Button>
        )}
      </div>
    </section>
  )
}
