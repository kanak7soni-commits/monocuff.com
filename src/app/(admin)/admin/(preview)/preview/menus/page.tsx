import type { Metadata } from 'next'
import { Suspense } from 'react'
import { HomeView } from '@/app/(shop)/[side]/HomeView'
import { drawableMenus } from '@/lib/site/drafts'
import { factValues, settingsWithFacts, wordsOnShop } from '@/lib/site/facts'
import { homeKey } from '@/lib/site/home'
import { homeWithDefaults } from '@/lib/site/home-defaults'
import type { MenusSettings } from '@/lib/site/settings'
import { requireStaff } from '@/server/admin/session'
import { readDocument } from '@/server/admin/site/documents'
import { viewedVersion } from '@/server/admin/site/viewed'
import { menusOnShop } from '@/server/site'
import { readStoredSettings } from '@/server/site/stored'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export const metadata: Metadata = { title: 'Preview' }

/** /admin/preview/menus: the header, the phone menu and the footer with their draft, around the home page as it is on the shop. */
export default function MenusPreview({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Preview searchParams={searchParams} />
    </Suspense>
  )
}

async function Preview({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff('content.view', '/admin/preview/menus')
  const [document, home, stored] = await Promise.all([readDocument('settings.menus'), readDocument(homeKey('men')), readStoredSettings()])
  const viewed = await viewedVersion<MenusSettings>('document', 'settings.menus', (await searchParams).version)
  const menus = await menusOnShop(drawableMenus(viewed?.value ?? document.value))
  const facts = factValues(stored)
  const current = !document.info.hasDraft
  return (
    <PreviewFrame what={current || viewed ? 'the menus and footer' : 'the draft of the menus and footer'} current={current} version={viewed?.version} backHref="/admin/site/menus" shopHref="/" menus={menus}>
      <HomeView side="men" home={wordsOnShop(homeWithDefaults(home.published), stored, facts)} settings={settingsWithFacts(stored, facts)} />
    </PreviewFrame>
  )
}
