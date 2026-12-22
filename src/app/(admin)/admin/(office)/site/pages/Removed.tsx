import { formatStamp } from '@/lib/admin-format'
import type { RemovedItem } from '@/server/admin/site/removed'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { BringBack } from './editor-parts'
import styles from './pages.module.css'

/** The pages or stories removed, at the end of their list, each with Bring back as a draft. Nothing while none is. */
export function Removed({ kind, items, canEdit, now }: { kind: 'page' | 'story'; items: readonly RemovedItem[]; canEdit: boolean; now: Date }) {
  if (!items.length) return null
  const what = kind === 'page' ? 'pages' : 'stories'
  return (
    <AdminSection id="removed" title="Removed" description={`These ${what} are kept with all their versions. Bring one back to edit and publish it again.`}>
      <DataTable<RemovedItem>
        caption={`Removed ${what}`}
        rows={items}
        rowKey={(row) => row.id}
        columns={[
          { key: 'title', header: kind === 'page' ? 'Page' : 'Story', width: '34%', phone: 'title', cell: (row) => row.title },
          { key: 'href', header: 'Web address', width: '26%', cell: (row) => <span className={styles.address}>{row.href}</span> },
          { key: 'removed', header: 'Removed', cell: (row) => `${formatStamp(row.at, now)}, ${row.by}` },
          ...(canEdit ? [{ key: 'back', header: 'Bring back', cell: (row: RemovedItem) => <BringBack kind={kind} id={row.id} title={row.title} /> }] : []),
        ]}
      />
    </AdminSection>
  )
}
