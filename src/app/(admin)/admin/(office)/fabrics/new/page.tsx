import type { Metadata } from 'next'
import { Suspense } from 'react'
import { requireStaff } from '@/server/admin/session'
import { fabricFormValue, listOfficeFabrics } from '@/server/admin/site/fabrics'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { FabricEditor } from '../FabricEditor'

export const metadata: Metadata = { title: 'Add a fabric' }

/** /admin/fabrics/new: adds a fabric. Managers and owners. */
export default function NewFabricScreen() {
  return (
    <>
      <SiteScreenHeader section="fabrics" title="Add a fabric" trail={[{ label: 'Fabrics', href: '/admin/fabrics' }, { label: 'Add a fabric' }]} shopHref={null} noLastChange />
      <Suspense fallback={<Skeleton lines={14} />}>
        <Screen />
      </Suspense>
    </>
  )
}

async function Screen() {
  await requireStaff('content.edit', '/admin/fabrics/new')
  const taken = (await listOfficeFabrics()).map((f) => f.slug)
  return <FabricEditor id={null} slug={null} value={fabricFormValue(null)} version={0} taken={taken} canUpload readOnly={null} />
}
