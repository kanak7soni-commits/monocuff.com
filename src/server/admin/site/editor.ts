import 'server-only'

import type { DocumentKey } from '@/lib/site/documents'
import { factOptions, factValues, type FactOption } from '@/lib/site/facts'
import type { LinkChoice } from '@/lib/site/links'
import { offersWhatsapp } from '@/lib/site/settings'
import { readStoredSettings } from '../../site/stored'
import { documentHistory, readDocument, type EditableDocument } from './documents'
import type { Revision } from './engine'
import { linkChoices } from './paths'

/*
 * What every site editor reads before it renders (request-time, inside Suspense): the facts with
 * their values now (the facts menu and the live preview), what a link can open (LinkField's list
 * and checks), and for a document its value, version and history. A page composes
 * these and passes plain data to its client form; client components never import src/server.
 */

export interface EditorContext {
  /** Every fact with its value from the settings on the shop now. */
  facts: FactOption[]
  /** Everything a link can open, by name and group (LinkField). */
  linkChoices: LinkChoice[]
}

export async function editorContext(): Promise<EditorContext> {
  const [settings, choices] = await Promise.all([readStoredSettings(), linkChoices()])
  // The express facts are offered while express delivery is on (STITCHFORD.md §5), WhatsApp's and doorstep pickup's while the shop offers them.
  const offered = { expressOn: settings.policies.expressOn, whatsappOn: offersWhatsapp(settings), pickupOn: settings.policies.returnsBy === 'pickup' }
  return { facts: factOptions(factValues(settings), offered), linkChoices: choices }
}

export interface DocumentEditor<K extends DocumentKey> {
  document: EditableDocument<K>
  history: Revision[]
  context: EditorContext
}

/** A document with its history and the editor's context, for its office screen. */
export async function loadDocumentEditor<K extends DocumentKey>(key: K): Promise<DocumentEditor<K>> {
  const [document, history, context] = await Promise.all([readDocument(key), documentHistory(key), editorContext()])
  return { document, history, context }
}
