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

/** Links ask for a new tab, which the frame does not allow. */
const withoutLinks = (html: string) => html.replace('<head>', '<head><base target="_blank">')

/**
 * The email's own page in a frame of its height, without scripts, its links leading nowhere. It opens
 * with the words as saved; as they change it is replaced in place, so it never flashes while someone types.
 */
function EmailFrame({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [opened] = useState(html)
  const shown = useRef(opened)
  const [height, setHeight] = useState(520)
  useEffect(() => {
    const element = frame.current!
    let observer: ResizeObserver | null = null
    const show = () => {
      const page = element.contentDocument
      if (!page) return
      if (shown.current !== html) {
        shown.current = html
        const from = page.documentElement.scrollTop
        page.replaceChild(page.adoptNode(new DOMParser().parseFromString(withoutLinks(html), 'text/html').documentElement), page.documentElement)
        page.documentElement.scrollTop = from
      }
      observer?.disconnect()
      observer = new ResizeObserver(() => setHeight(page.body.offsetHeight))
      observer.observe(page.body)
    }
    const load = () => {
      shown.current = opened
      show()
    }
    element.addEventListener('load', load)
    // The frame may have loaded before the page became interactive.
    const page = element.contentDocument
    const ready = page?.URL === 'about:srcdoc' && page.readyState === 'complete'
    const timer = ready ? setTimeout(show, shown.current === html ? 0 : REST) : undefined
    return () => {
      element.removeEventListener('load', load)
      clearTimeout(timer)
      observer?.disconnect()
    }
  }, [html, opened])
  return <iframe ref={frame} srcDoc={withoutLinks(opened)} title="Preview of the email" sandbox="allow-same-origin" className={styles.frame} style={{ height }} />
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
