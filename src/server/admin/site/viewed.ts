import 'server-only'

import { notFound } from 'next/navigation'
import { changesBetween, type Change, type ComparedKey } from '@/lib/site/changes'
import { pageDocumentSchema, storyDocumentSchema } from '@/lib/site/content'
import { DOCUMENTS, type DocumentKey } from '@/lib/site/documents'
import { factValues } from '@/lib/site/facts'
import { versionSentence } from '@/lib/site/versions'
import { readStoredSettings } from '../../site/stored'
import { withAddressesNow } from './addresses'
import { homeVersion, readDocument } from './documents'
import { revisionById, type RevisionKind } from './engine'

/** What a preview draws in place of the draft: a kept version's words, and the band's sentence about them. */
export interface ViewedVersion<Value> {
  value: Value
  /** The version in a sentence: "version 3, published on 21 October at 6 pm by Priya Nair". */
  version: string
}

/**
 * A kept version's words, read as they would be restored: with addresses that have changed since,
 * and the parts a home page of its time kept elsewhere. Null when it does not exist, or belongs to
 * something else.
 */
export async function versionWords(kind: RevisionKind, ref: string, id: number) {
  const revision = await revisionById(kind, ref, id)
  if (!revision) return null
  const schema = kind === 'page' ? pageDocumentSchema : kind === 'story' ? storyDocumentSchema : DOCUMENTS[ref as DocumentKey].schema
  const snapshot = await withAddressesNow(schema, ref === 'home.men' ? await homeVersion(revision.snapshot) : revision.snapshot)
  // A version that would no longer pass every check is read as it was kept.
  const checked = schema.safeParse(snapshot)
  return { value: checked.success ? checked.data : snapshot, revision }
}

/**
 * The version a preview is asked for (`?version=<its id>`, View in the version history), or null for
 * the preview's usual draft. A version that does not exist is Page not found.
 */
export async function viewedVersion<Value>(kind: RevisionKind, ref: string, asked: string | string[] | undefined): Promise<ViewedVersion<Value> | null> {
  if (asked === undefined) return null
  const id = Number(asked)
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) notFound()
  const viewed = await versionWords(kind, ref, id)
  if (!viewed) notFound()
  const sentence = versionSentence(viewed.revision)
  return { value: viewed.value as Value, version: sentence.charAt(0).toLowerCase() + sentence.slice(1) }
}

/** What restoring a version of a document would change in what it holds now (its draft, when one is waiting), or null when there is no such version. */
export async function changesOfVersion(key: ComparedKey, id: number): Promise<Change[] | null> {
  const [document, version, settings] = await Promise.all([readDocument(key), versionWords('document', key, id), readStoredSettings()])
  return version && changesBetween(key, document.value, version.value, factValues(settings))
}
