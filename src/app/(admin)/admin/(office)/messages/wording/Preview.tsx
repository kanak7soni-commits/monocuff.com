'use client'

import { useEffect, useRef, useState } from 'react'
import { emailHtml, type EmailLook } from '@/lib/email-html'
import { compose, messageEnds, messageSender, smsLength, type Details, type MessageSettings } from '@/lib/site/messages'
import type { WordingScreen } from './load'
import styles from './wording.module.css'

/** How long typing rests before the preview follows it. */
const REST = 250

/** An email as a customer opens it: who it is from, its subject and the message as the shop lays it out. */
export function EmailPreview({ subject, text, value, details, look, shop }: { subject: string; text: string; value: MessageSettings; details: Details } & Pick<WordingScreen, 'look' | 'shop'>) {
  const { name, replyTo } = messageSender(value, { store: { name: shop.name }, contact: { clientServices: { email: shop.careEmail } } })
  const own: EmailLook = { ...look, footer: [compose(messageEnds(value).footer, details)] }
  return (
    <div className={styles.message}>
      <dl className={styles.envelope}>
        <div>
          <dt>From</dt>
          <dd>
            {name} <span className={styles.address}>{shop.from}</span>
          </dd>
        </div>
        <div>
          <dt>Replies to</dt>
          <dd>{replyTo}</dd>
        </div>
        <div>
          <dt>Subject</dt>
          <dd>{subject}</dd>
        </div>
      </dl>
      <EmailFrame html={emailHtml({ subject, text, look: own })} />
    </div>
  )
}

/**
 * The email's own page in a frame of its height, without scripts, its links leading nowhere. It is
 * written again in place as the words change, so it never flashes while someone types.
 */
function EmailFrame({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const written = useRef(false)
  const [height, setHeight] = useState(520)
  useEffect(() => {
    let observer: ResizeObserver | null = null
    const timer = setTimeout(
      () => {
        const page = frame.current?.contentDocument
        if (!page) return
        written.current = true
        const from = page.documentElement?.scrollTop ?? 0
        page.open()
        // Links ask for a new tab, which the frame does not allow.
        page.write(html.replace('<head>', '<head><base target="_blank">'))
        page.close()
        page.documentElement.scrollTop = from
        observer = new ResizeObserver(() => setHeight(page.body.offsetHeight))
        observer.observe(page.body)
      },
      written.current ? REST : 0,
    )
    return () => {
      clearTimeout(timer)
      observer?.disconnect()
    }
  }, [html])
  return <iframe ref={frame} title="Preview of the email" sandbox="allow-same-origin" className={styles.frame} style={{ height }} />
}

/** "₹ and ’", for the characters that make an SMS longer. */
const listed = (characters: readonly string[]) => (characters.length < 2 ? characters.join('') : `${characters.slice(0, -1).join(', ')} and ${characters.at(-1)}`)

/** A text message as it arrives, with its length as an SMS. */
export function TextPreview({ text }: { text: string }) {
  const { characters, parts, special } = smsLength(text)
  return (
    <div className={styles.message}>
      <p className={styles.text}>{text}</p>
      <p className={styles.length}>
        As an SMS, this example has <span className="num">{characters}</span> characters and is charged as {parts} SMS.{' '}
        {special.length
          ? `With ${listed(special)} in the text, an SMS holds 70 characters, or 67 for each part of a longer message, instead of 160 and 153.`
          : 'An SMS holds 160 characters, or 153 for each part of a longer message.'}
      </p>
    </div>
  )
}
