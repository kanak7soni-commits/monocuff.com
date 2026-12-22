'use client'

import { useState, type ReactNode } from 'react'
import { ConfirmDialog, type ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { Button } from '@/ui/Button'

/**
 * Sends one message, asked first. The dialog is made when it is first opened, so a list of fifty
 * messages does not carry fifty of them.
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
  const [open, setOpen] = useState<boolean | null>(null)
  return (
    <>
      <Button variant="text" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {label}
        <span className="visually-hidden">{what}</span>
      </Button>
      {open !== null ? (
        <ConfirmDialog open={open} onClose={() => setOpen(false)} title={title} confirmLabel={label} pendingLabel="Sending" hidden={{ id }} action={action}>
          {children}
        </ConfirmDialog>
      ) : null}
    </>
  )
}
