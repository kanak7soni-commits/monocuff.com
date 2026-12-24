'use client'

import { useState } from 'react'
import { Button } from '@/ui/Button'
import { Drawer } from '@/ui/Drawer'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { Typeset } from '@/ui/Typeset'
import { useWhenHidden } from '@/ui/useWhenHidden'
import styles from './CancelOnline.module.css'

export interface CancelOnlineProps {
  number: string
  /** What happens to the payment: "You have not been charged." (onlineCancellation). */
  money: string
  /** Cancels the order; null once it has been, or why it could not be. The page then shows the order as cancelled. */
  cancel: () => Promise<string | null>
}

/**
 * "Cancel this order", in the account and in Track an order, while the shop lets customers cancel
 * online and the order is not yet packed: asks once, says what happens to the payment, and cancels.
 */
export function CancelOnline({ number, money, cancel }: CancelOnlineProps) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useWhenHidden(() => setOpen(false))

  async function confirm() {
    setPending(true)
    setProblem(null)
    const refused = await cancel().catch((error: unknown) => oldPage(error) ?? 'We could not cancel your order. Please check your connection and try again.')
    setPending(false)
    if (refused) setProblem(refused)
    else setOpen(false)
  }

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setProblem(null)
          setOpen(true)
        }}
      >
        Cancel this order
      </Button>
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={`Cancel order ${number}?`}
        side="bottom"
        footer={
          <div className={styles.actions}>
            <Button fullWidth onClick={confirm} loading={pending} loadingLabel="Cancelling your order">
              Cancel order
            </Button>
            <Button variant="secondary" fullWidth onClick={() => setOpen(false)} disabled={pending}>
              Keep order
            </Button>
          </div>
        }
      >
        <div className={styles.body}>
          <p>
            All items in this order will be cancelled. <Typeset text={money} />
          </p>
          <p className={styles.note}>To change the order or cancel some of its items, please contact customer care.</p>
          {problem ? (
            <p role="alert" className={styles.problem}>
              <Icon name="alert" size={16} />
              <span>{problem}</span>
            </p>
          ) : null}
        </div>
      </Drawer>
    </>
  )
}
