import 'server-only'

import { factDefinition, type FactName } from '@/lib/site/facts'
import { factsFollowing } from '@/lib/site/setting-facts'
import type { SettingsGroup } from '@/lib/site/settings'
import { readStoredSettings } from '../../site/stored'
import { factUsage, type Place } from './usage'

/*
 * What the Settings screens (Store details, Contact and legal, Policies, Delivery) read besides the
 * document itself (loadDocumentEditor): for each value, the facts that follow it and the stored
 * pages, stories and documents whose words state those facts ("Pages that use this value"), so an owner
 * sees what a change reaches before saving it. Request-time: render inside Suspense.
 */

export interface StatedIn {
  /** The facts that follow the value, as the facts menu names them ("Days to return"). */
  facts: { name: FactName; label: string }[]
  /** Where the site's stored words state one of those facts, each with its editor's address. */
  places: Place[]
}

/** For each path of a settings group, its facts and where their words are (published or in a draft). */
export async function whereSettingsStated(group: SettingsGroup, paths: readonly string[]): Promise<Record<string, StatedIn>> {
  const [settings, usage] = await Promise.all([readStoredSettings(), factUsage()])
  return Object.fromEntries(
    paths.map((path) => {
      const facts = factsFollowing(group, path, settings)
      const places = new Map<string, Place>()
      for (const name of facts) for (const place of usage.get(name) ?? []) places.set(place.officeHref + place.label, place)
      return [
        path,
        {
          facts: facts.map((name) => ({ name, label: factDefinition(name)?.label ?? name })),
          places: [...places.values()].sort((a, b) => a.label.localeCompare(b.label)),
        },
      ]
    }),
  )
}
