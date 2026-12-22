import { messagesNotInUse, type MessageKindKey, type MessageSettings } from '@/lib/site/messages'
import { Notice } from '@/ui/Notice'
import styles from './wording.module.css'

/**
 * Says above an editor that words published earlier are not used: the shop has changed since, and a detail
 * in them is no longer there (or one is missing). The form names the problem itself, under its fields.
 */
export function NotInUse({ published, part }: { published: MessageSettings; part: MessageKindKey | 'emails' }) {
  if (!messagesNotInUse(published).includes(part)) return null
  return (
    <Notice tone="error" title="Some of your wording here is not in use." className={styles.notInUse}>
      The details available for {part === 'emails' ? 'the end of every email' : 'this message'} have changed since you published your text, so customers receive the original wording. Correct your text and publish it again.
    </Notice>
  )
}
