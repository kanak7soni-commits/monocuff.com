import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { HomeView } from '@/app/(shop)/[side]/HomeView'
import { previewBand } from '@/lib/admin-sides'
import { factValues, resolveFacts, settingsWithFacts } from '@/lib/site/facts'
import { homeKey } from '@/lib/site/home'
import { scopeOf, sidesWith, type Side } from '@/lib/sides'
import { requireStaff } from '@/server/admin/session'
import { readStoredDocument, readStoredSettings } from '@/server/site/stored'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'
import styles from './sides-preview.module.css'

export const metadata: Metadata = { title: 'Preview' }

type Params = Promise<{ side: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

const asSide = (value: unknown): Side | null => (value === 'women' || value === 'men' ? value : null)

/**
 * /admin/preview/sides/women?off=men (and ?on=men): the staff preview of a side turned off or on,
 * from the owner's dialog (spec/SIDES.md §20.8). The home page the shop would show, with its
 * header, menu and footer, drawn with the proposed sides, under an inverse bar that says customers
 * still see the shop as it is. Staff only, never indexed (an office page). The closed-side page
 * itself is described in the dialog rather than previewed.
 */
export default function SidesPreview({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Preview params={params} searchParams={searchParams} />
    </Suspense>
  )
}

async function Preview({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ side: raw }, query] = await Promise.all([params, searchParams])
  await requireStaff('content.view', `/admin/preview/sides/${encodeURIComponent(raw)}`)
  const shown = asSide(raw)
  const off = asSide(query.off)
  const on = asSide(query.on)
  const changed = off ?? on
  if (!shown || !changed) notFound()
  const stored = await readStoredSettings()
  const proposed = sidesWith(scopeOf(stored.sides), changed, Boolean(on))
  if (!proposed.women && !proposed.men) notFound()
  const scope = scopeOf(proposed)
  // The home page shown must be open in the proposed state.
  if (!scope.open.includes(shown)) notFound()
  const settings = { ...stored, sides: proposed }
  const facts = factValues(settings)
  const [home, bands] = await Promise.all([readStoredDocument(homeKey(shown)), readStoredDocument('home.bands')])
  const words = previewBand(changed, Boolean(on))
  return (
    <PreviewFrame
      what=""
      backHref="/admin/sides"
      scope={scope}
      band={
        <div className={styles.band} role="region" aria-label="Preview for staff">
          <p className={styles.text}>
            <strong>{words.lead}</strong> {words.rest}
          </p>
          <Link href="/admin/sides" className={styles.link}>
            Back to the office
          </Link>
        </div>
      }
    >
      <HomeView side={shown} home={resolveFacts(home, facts)} bands={resolveFacts(bands, facts)} settings={settingsWithFacts(settings, facts)} />
    </PreviewFrame>
  )
}
