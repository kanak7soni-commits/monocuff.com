'use client'

import { putWordBackAction } from '@/app/actions/admin/site/word-history'
import { refused } from '@/lib/admin-result'
import { ActionButton } from '@/ui/admin/ActionButton'
import { useUnsavedOnScreen } from '@/ui/admin/DraftBar'

// Restored now, the form would keep what was typed and could no longer be saved.
const saveFirst = async () => refused('Please save your changes on this screen first, then restore this text.')

/** Restore, beside an earlier name or text in the History of a category, a fabric or a collection: it goes into the form on the same screen, so what is typed there is saved first. */
export function RestoreWord({ words, hidden }: { words: string; hidden: Record<string, string> }) {
  const unsaved = useUnsavedOnScreen()
  return <ActionButton label="Restore" hiddenText={` ${words}`} pendingLabel="Restoring" action={unsaved ? saveFirst : putWordBackAction} hidden={hidden} variant="text" />
}
