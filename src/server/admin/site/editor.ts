import 'server-only'

import type { DocumentKey } from '@/lib/site/documents'
import { factOptions, factValues, type FactOption } from '@/lib/site/facts'
import { pathSuggestions } from '@/lib/site/links'
import { offersWhatsapp } from '@/lib/site/settings'
import { readStoredSettings } from '../../site/stored'
import { documentHistory, readDocument, type EditableDocument } from './documents'
import type { Revision } from './engine'
import { sitePathIndex } from './paths'

/*
 * What every site editor reads before it renders (request-time, inside Suspense): the facts with
 * their values now (the facts menu and the live preview), the site's addresses (LinkField's
 * suggestions and checks), and for a document its value, version and history. A page composes
 * these and passes plain data to its client form; client components never import src/server.
 */

export interface EditorContext {
  /** Every fact with its value from the settings on the shop now. */
  facts: FactOption[]
  /** Every address that answers on the shop, shortest first (LinkField). */
  paths: string[]
}

export async function editorContext(): Promise<EditorContext> {
  const [settings, index] = await Promise.all([readStoredSettings(), sitePathIndex()])
  // The express facts are offered while express delivery is on (STITCHFORD.md §5), WhatsApp's while it is offered.
  return { facts: factOptions(factValues(settings), { expressOn: settings.policies.expressOn, whatsappOn: offersWhatsapp(settings) }), paths: pathSuggestions(index) }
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
