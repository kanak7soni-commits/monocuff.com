import 'server-only'

import { missingIn, type CopyField } from '@/lib/site/copy-checks'
import { documentDefinition, type DocumentKey } from '@/lib/site/documents'
import { factOptions, factValues, type FactOption } from '@/lib/site/facts'
import { missingChoice, siteIndexOf, type LinkChoice } from '@/lib/site/links'
import { offersWhatsapp } from '@/lib/site/settings'
import { readStoredSettings } from '../../site/stored'
import { documentHistory, readDocument, type EditableDocument } from './documents'
import type { Revision } from './engine'
import { linkableAddresses } from './paths'

/*
 * What every site editor reads before it renders (request-time, inside Suspense): the facts with
 * their values now (the facts menu and the live preview), what a link can open (LinkField's list
 * and checks), and for a document its value, version and history. A page composes
 * these and passes plain data to its client form; client components never import src/server.
 */

export interface EditorContext {
  /** Every fact with its value from the settings on the shop now. */
  facts: FactOption[]
  /** Everything a link can open, by name and group (LinkField), the old addresses that lead on, and the addresses with no page that what is published links to already. */
  linkChoices: LinkChoice[]
}

/** `published`: the words of what is in the shop now, whose links the editor may keep though one leads nowhere (`missingIn`). */
export async function editorContext(published: readonly CopyField[] = []): Promise<EditorContext> {
  const [settings, choices] = await Promise.all([readStoredSettings(), linkableAddresses()])
  // The express facts are offered while express delivery is on (STITCHFORD.md §5), WhatsApp's and doorstep pickup's while the shop offers them.
  const offered = { expressOn: settings.policies.expressOn, whatsappOn: offersWhatsapp(settings), pickupOn: settings.policies.returnsBy === 'pickup' }
  return { facts: factOptions(factValues(settings), offered), linkChoices: [...choices, ...missingIn(published, siteIndexOf(choices)).map(missingChoice)] }
}

export interface DocumentEditor<K extends DocumentKey> {
  document: EditableDocument<K>
  history: Revision[]
  context: EditorContext
}

/** A document with its history and the editor's context, for its office screen. */
export async function loadDocumentEditor<K extends DocumentKey>(key: K): Promise<DocumentEditor<K>> {
  const [document, history] = await Promise.all([readDocument(key), documentHistory(key)])
  return { document, history, context: await editorContext(documentDefinition(key).copy?.(document.published)) }
}
