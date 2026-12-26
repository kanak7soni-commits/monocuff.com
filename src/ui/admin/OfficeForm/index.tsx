'use client'

import { useSyncExternalStore, type ComponentProps, type ReactNode } from 'react'
import { unreadFields } from '@/ui/TextInput/unread'
import styles from './OfficeForm.module.css'

const subscribeNothing = () => () => {}

/** Whether this part of the page answers yet: false in the HTML the server sends, true from the moment React has taken it over. */
function usePageReady(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  )
}

/**
 * The `<form>` of every office form that React handles (`onSubmit`). Its fields wait until the page is ready:
 * what is typed, chosen or sent before React has taken a form over would be put back to the saved value, and
 * the next save would go without it. Until then the form is `inert`: it looks as it will, and takes no
 * typing. Nothing is seen of this on a usual connection; a form that waits for more than a moment is dimmed,
 * so that it does not seem to ignore the person.
 *
 * A date, a time or a number that is not finished holds the form back: the browser would send it as blank.
 *
 * What was chosen in a form that was left is gone, as was said on leaving. With `autocomplete` on, the browser would
 * put it back by itself after Back, on the screen only: "Not taking orders" ticked, and "Open" saved.
 *
 * Forms the browser sends by itself (the filters of a list, signing in) are plain `<form>`s: they keep what is
 * typed at any moment. tests/unit/office-forms.test.ts holds every form of the office to this.
 */
export function OfficeForm({ inert, className, onSubmit, autoComplete = 'off', ...form }: ComponentProps<'form'>) {
  const ready = usePageReady()
  return (
    <form
      {...form}
      autoComplete={autoComplete}
      onSubmit={(event) => {
        const [unread] = unreadFields(event.currentTarget)
        if (!unread) return onSubmit?.(event)
        event.preventDefault()
        unread.focus()
      }}
      inert={inert || !ready || undefined}
      className={[className, ready ? null : styles.waiting].filter(Boolean).join(' ') || undefined}
    />
  )
}

/**
 * The same for what stands outside a form and answers only once the page is ready: the ticks of a list, a
 * file to read, the buttons of an editor's bar. Its box takes no part in the layout.
 */
export function WhenReady({ children }: { children: ReactNode }) {
  const ready = usePageReady()
  return (
    <div inert={!ready || undefined} className={ready ? styles.parts : `${styles.parts} ${styles.waitingParts}`}>
      {children}
    </div>
  )
}
