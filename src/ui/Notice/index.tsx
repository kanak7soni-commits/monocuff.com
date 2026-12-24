import type { ReactNode, Ref } from 'react'
import { Icon, type IconName } from '@/ui/Icon'
import styles from './Notice.module.css'

export interface NoticeProps {
  /** `success` in madras green (announced politely), `error` in bengal red (announced at once), `info` in ink. */
  tone: 'info' | 'success' | 'error'
  /** A short first sentence in a heavier weight ("Your payment was unsuccessful."). */
  title?: string
  children: ReactNode
  className?: string
  /** For an answer that takes the place of its form and is given the focus, which reads it out: it has no role then, or it would be read out twice. */
  focusRef?: Ref<HTMLDivElement>
}

const icons: Record<NoticeProps['tone'], IconName> = {
  info: 'info',
  success: 'check-circle',
  error: 'alert',
}

/** An inline message beside what it refers to, on poplin, with an icon as well as a colour. */
export function Notice({ tone, title, children, className, focusRef }: NoticeProps) {
  const role = focusRef ? undefined : tone === 'error' ? 'alert' : tone === 'success' ? 'status' : undefined
  return (
    <div ref={focusRef} tabIndex={focusRef ? -1 : undefined} role={role} className={[styles.notice, styles[tone], className].filter(Boolean).join(' ')}>
      <Icon name={icons[tone]} size={18} className={styles.icon} />
      <div className={styles.body}>
        {title ? <strong className={styles.title}>{title}</strong> : null}
        {title ? ' ' : null}
        {children}
      </div>
    </div>
  )
}
