'use client'

import { nameInSentence } from '@/lib/listing'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'

/** "In a sentence": how the name of a category, a collection or a fabric reads after other words, for proper names ("Nehru jackets"). Left blank, it is worked out from the name. */
export function InSentenceField({ id, name, value, error, onChange, example = 'Nehru jackets' }: { example?: string; id: string; name: string; value: string; error?: string; onChange: (next: string) => void }) {
  const worked = nameInSentence(name.trim())
  return (
    <Field id={id} label="In a sentence" optional hint={`How the name is written within a sentence, to keep the capital letter in proper names such as ${example}. ${worked ? `Leave blank to use “${worked}”. ` : ''}Up to 40 characters.`} error={error}>
      {(p) => <TextInput {...p} name="inSentence" value={value} maxLength={40} autoComplete="off" onChange={(e) => onChange(e.target.value)} />}
    </Field>
  )
}
