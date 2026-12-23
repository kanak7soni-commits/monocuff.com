import { Suspense } from 'react'
import { readCollectionSlugs } from '@/server/listing-paths'
import { ViewOnShop } from '../../_shell/SiteScreen'

/** "View in shop" for what every collection shares: the first collection on the shop now, or none. */
export function FirstCollectionLink() {
  return (
    <Suspense fallback={null}>
      <Link />
    </Suspense>
  )
}

async function Link() {
  const [first] = (await readCollectionSlugs()).men
  return first ? <ViewOnShop href={`/men/${first}`} /> : null
}
