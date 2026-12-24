import { Suspense } from 'react'
import { connection } from 'next/server'
import { PageRead } from '@/ui/admin/PageRead'
import { PageHeading, type PageHeadingProps } from './PageHeading'

export type PageHeaderProps = PageHeadingProps

/** When the page was read, for its forms and dialogs (PageRead). */
async function Reading() {
  await connection()
  return <PageRead at={new Date().getTime()} />
}

/**
 * The top of every office page: breadcrumbs, the title in the house face with its status,
 * a muted line, and the page's actions.
 */
export function PageHeader(props: PageHeaderProps) {
  return (
    <>
      <PageHeading {...props} />
      <Suspense fallback={null}>
        <Reading />
      </Suspense>
    </>
  )
}
