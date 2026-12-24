'use client'

import { useRef, useState, type ReactNode } from 'react'
import { ConfirmDialog, type ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { useRefresh } from '@/ui/admin/useRefresh'
import { Button } from '@/ui/Button'

/**
 * Sends one message, asked first. The dialog is made when it is first opened, so a list of fifty
 * messages does not carry fifty of them. When the message could not be sent, the dialog says why, and
 * the list is read again as it closes: the message may no longer be one of those shown.
 */
export function SendMessage({
  id,
  label,
  what,
  title,
  action,
  children,
}: {
  id: string
  /** "Send again" */
  label: string
  /** Read after the label, as every row has the button: "Order confirmed to ananya@example.in". */
  what: string
  title: string
  action: ConfirmAction
  children: ReactNode
}) {
  const refresh = useRefresh()
  const [open, setOpen] = useState<boolean | null>(null)
  const refused = useRef(false)

  const send: ConfirmAction = async (previous, form) => {
    const result = await action(previous, form)
    refused.current = !result.ok
    return result
  }
  function close() {
    setOpen(false)
    if (refused.current) void refresh()
    refused.current = false
  }

  return (
    <>
      <Button variant="text" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {label}
        <span className="visually-hidden">{what}</span>
      </Button>
      {open !== null ? (
        <ConfirmDialog open={open} onClose={close} title={title} confirmLabel={label} pendingLabel="Sending" hidden={{ id }} action={send}>
          {children}
        </ConfirmDialog>
      ) : null}
    </>
  )
}
