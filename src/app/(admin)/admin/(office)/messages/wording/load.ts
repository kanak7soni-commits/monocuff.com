import 'server-only'

import type { EmailLook } from '@/lib/email-html'
import { siteUrl } from '@/lib/metadata'
import { messagesChanged, type MessageDetails, type MessageKindKey, type MessageSettings } from '@/lib/site/messages'
import { offersWhatsapp } from '@/lib/site/settings'
import { draftLine, historyRows, type HistoryRow } from '@/lib/site/versions'
import { sampleDetails } from '@/server/admin/message-samples'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { documentHistory, readDocument } from '@/server/admin/site/documents'
import { emailFrom, emailLook } from '@/server/email-look'
import { connectedChannels } from '@/server/senders'
import { getSettings } from '@/server/site'

/*
 * What the screens of Messages, Wording read at request time (inside Suspense), checked for the staff
 * member: the `messages` document whole, since every message shares one draft; and for the previews the
 * sample details, the look of an email and where it comes from, all as the shop's settings are now.
 */

/** Everything an editor of the words is given besides the part of them it edits. */
export interface WordingScreen {
  /** The document an editor starts from: the draft when there is one, else what is in use. */
  value: MessageSettings
  version: number
  /** The state line for the DraftBar. */
  state: string
  hasDraft: boolean
  scheduledAt: string | null
  /** What the draft changes (messagesChanged). */
  waiting: (MessageKindKey | 'emails')[]
  history: HistoryRow[]
  /** Why this person cannot change it, or null. */
  readOnly: string | null
  /** Whose unsaved words are kept (KeptWords): the staff member the page was drawn for. */
  staffId: string
  look: EmailLook
  /** The store as the sender follows it while the owner's fields are blank, and the address emails come from. */
  shop: { name: string; careEmail: string; from: string }
  /** WhatsApp is offered in the shop. */
  whatsapp: boolean
  /** A provider sends messages to mobile numbers. */
  sendsToMobile: boolean
}

export const WORDING_PATH = '/admin/messages/wording'

export async function loadWording(path: string = WORDING_PATH): Promise<{ screen: WordingScreen; published: MessageSettings; samples: Record<MessageKindKey, MessageDetails> }> {
  const staff = await requireStaff('content.view', path)
  const [document, history, settings] = await Promise.all([readDocument('messages'), documentHistory('messages'), getSettings()])
  const { info, published } = document
  const value: MessageSettings = { ...document.value, kinds: document.value.kinds ?? {} }
  const canEdit = can(staff.role, 'content.edit')
  const whatsapp = offersWhatsapp(settings)
  const look = emailLook(settings, value)
  return {
    published,
    samples: sampleDetails(settings),
    screen: {
      value,
      version: info.version,
      state: canEdit && !info.hasDraft ? 'Changes apply to messages sent after you publish them.' : draftLine(info),
      hasDraft: info.hasDraft,
      scheduledAt: info.scheduledAt?.toISOString() ?? null,
      waiting: info.hasDraft ? messagesChanged(published, value) : [],
      history: historyRows(history),
      readOnly: canEdit ? null : 'You can view the wording of messages. Only managers and owners can edit it.',
      staffId: staff.id,
      // The shop's own pictures by their path, so the preview shows them wherever the office is open.
      look: { ...look, picture: look.picture && { ...look.picture, src: look.picture.src.replace(siteUrl(), '') } },
      shop: { name: settings.store.name, careEmail: settings.contact.clientServices.email, from: emailFrom(settings) },
      whatsapp,
      sendsToMobile: connectedChannels().some((channel) => channel === 'sms' || (channel === 'whatsapp' && whatsapp)),
    },
  }
}
