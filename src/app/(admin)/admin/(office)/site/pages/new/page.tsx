import type { Metadata } from 'next'
import { Suspense } from 'react'
import type { ContentSection } from '@/content/types'
import { CONTENT_SECTIONS } from '@/lib/site/content'
import { requireStaff } from '@/server/admin/session'
import { blankPage, loadNewPageEditor } from '@/server/admin/site/written'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { PageEditor } from '../PageEditor'

export const metadata: Metadata = { title: 'Add a page' }

/**
 * /admin/site/pages/new (?section=help|legal|house): adds a page to Help, Legal or The house. The
 * same editor as every page; the first Save draft (or Publish) adds it and moves to its own
 * screen. Managers and owners only.
 */
export default function NewPageScreen({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <>
      <SiteScreenHeader section="site-pages" title="Add a page" trail={[{ label: 'Pages', href: '/admin/site/pages' }, { label: 'Add a page' }]} shopHref={null} noLastChange />
      <Suspense fallback={<Skeleton lines={16} />}>
        <Screen searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function Screen({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaff('content.edit', '/admin/site/pages/new')
  const asked = (await searchParams).section
  const section: ContentSection = typeof asked === 'string' && (CONTENT_SECTIONS as readonly string[]).includes(asked) ? (asked as ContentSection) : 'help'
  const { context } = await loadNewPageEditor()
  return (
    <PageEditor
      id={null}
      href={null}
      section={section}
      fixed={false}
      value={blankPage()}
      version={0}
      state="A new page: not on the shop until you publish it."
      hasDraft={false}
      isPublished={false}
      facts={context.facts}
      paths={context.paths}
      products={{}}
      history={[]}
      linkedFrom={[]}
      readOnly={null}
      canUpload
    />
  )
}
