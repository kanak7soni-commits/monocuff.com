import type { Metadata } from 'next'
import { Suspense } from 'react'
import { removeSubscriberAction } from '@/app/actions/admin/newsletter'
import { countLabel } from '@/lib/admin-format'
import { subscriberSource, type SubscriberRow } from '@/lib/admin-newsletter'
import { dateParam, hrefWith, oneOf, pageParam, param, type SearchParamsRecord } from '@/lib/admin-query'
import { SUBSCRIBER_PAGE_SIZE, listSubscribers, subscriberCounts } from '@/server/admin/newsletter'
import { requireStaff } from '@/server/admin/session'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterDate, FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { Pagination } from '@/ui/admin/Pagination'
import { Stamp } from '@/ui/admin/Stamp'
import { Chip } from '@/ui/admin/StatusChip'
import { Icon } from '@/ui/Icon'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../_shell/SiteScreen'
import styles from '../_catalogue/catalogue.module.css'
import newsletterStyles from './newsletter.module.css'

export const metadata: Metadata = { title: 'Newsletter' }

const PATH = '/admin/newsletter'

/**
 * /admin/newsletter: the people who receive the newsletter, newest first, found by email address
 * and the day they signed up; the list (as filtered) downloaded as a spreadsheet; one removed when
 * they ask, after a question. Owners and managers (newsletter.manage); assistants are sent to the
 * no-access page.
 */
export default function NewsletterScreen({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      {/* No "Last changed" line: the list changes as people sign up and leave, and a download changes nothing. */}
      <SiteScreenHeader section="newsletter" noLastChange />
      <Suspense fallback={<Skeleton lines={12} />}>
        <SubscribersList searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function SubscribersList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  await requireStaff('newsletter.manage', hrefWith(PATH, params, {}))
  const q = param(params, 'q')
  const from = dateParam(params, 'from')
  const to = dateParam(params, 'to')
  const state = oneOf(params, 'state', ['left', 'all'] as const)
  const page = pageParam(params)
  const [{ rows, total }, counts] = await Promise.all([listSubscribers({ q, from, to, state, page }), subscriberCounts()])
  const now = new Date()
  const filters = { q, from, to, state }
  const active = [q, from, to, state].filter(Boolean).length
  const download = hrefWith(`${PATH}/export`, {}, filters)
  const noun = state === 'left' ? 'person who left' : 'subscriber'

  return (
    <>
      <div className={newsletterStyles.summary}>
        <p className={newsletterStyles.counts}>
          <span>
            <strong className="num">{counts.subscribed.toLocaleString('en-IN')}</strong> {counts.subscribed === 1 ? 'person receives' : 'people receive'} the newsletter
          </span>
          <span>
            <strong className="num">{counts.recent.toLocaleString('en-IN')}</strong> signed up in the last 30 days
          </span>
          <span>
            <strong className="num">{counts.left.toLocaleString('en-IN')}</strong> {counts.left === 1 ? 'has' : 'have'} left it
          </span>
        </p>
        {total > 0 ? (
          <a href={download} download className={newsletterStyles.download}>
            <Icon name="arrow-right" size={16} className={newsletterStyles.downloadIcon} />
            <span className={newsletterStyles.downloadLabel}>Download {active ? 'these' : 'the list'} as a spreadsheet</span>
            <span className={newsletterStyles.downloadNote}>
              {countLabel(total, noun, state === 'left' ? 'people who left' : 'subscribers')}, a CSV file for a spreadsheet or mailing service
            </span>
          </a>
        ) : null}
      </div>

      <FiltersBar action={PATH} label="Find subscribers" active={active}>
        <FilterSearch name="q" label="Email address" hint="All or part of it" defaultValue={q} />
        <FilterDate name="from" label="Signed up from" defaultValue={from} />
        <FilterDate name="to" label="Signed up until" defaultValue={to} />
        <FilterSelect
          name="state"
          label="Showing"
          allLabel="People who receive it"
          options={[
            { value: 'left', label: 'People who left it' },
            { value: 'all', label: 'Everyone' },
          ]}
          defaultValue={state}
        />
      </FiltersBar>

      <DataTable<SubscriberRow>
        caption={active ? 'Subscribers matching the filters' : 'Subscribers'}
        rows={rows}
        rowKey={(row) => row.email}
        isMuted={(row) => row.unsubscribedAt !== null}
        columns={[
          { key: 'email', header: 'Email address', phone: 'title', cell: (row) => <span className={newsletterStyles.email}>{row.email}</span> },
          { key: 'signed', header: 'Signed up', width: '16%', cell: (row) => <Stamp at={row.consentAt} now={now} /> },
          { key: 'where', header: 'Where', width: '14%', cell: (row) => subscriberSource(row.source) },
          {
            key: 'state',
            header: 'Receives it',
            width: '16%',
            cell: (row) =>
              row.unsubscribedAt ? (
                <span className={styles.state}>
                  <Chip tone="neutral">Left</Chip>
                  <Stamp at={row.unsubscribedAt} now={now} />
                </span>
              ) : (
                <Chip tone="positive">Yes</Chip>
              ),
          },
          {
            key: 'remove',
            header: 'Remove',
            width: '10rem',
            cell: (row) => (
              <ConfirmDialog
                title={`Remove ${row.email}?`}
                confirmLabel={`Remove ${row.email}`}
                pendingLabel="Removing the address"
                trigger={{ label: 'Remove', variant: 'text', hiddenText: ` ${row.email}` }}
                hidden={{ email: row.email }}
                action={removeSubscriberAction}
              >
                <p>
                  The address is deleted from the newsletter list, so it receives nothing more and is no longer kept. This cannot be undone; they can sign up again themselves. Remember to remove it from the
                  mailing service too if you have sent it a downloaded list.
                </p>
              </ConfirmDialog>
            ),
          },
        ]}
        empty={
          active ? (
            'No one matches these filters.'
          ) : (
            <>No one has signed up yet. People sign up in the footer of every page, at checkout and in their account. Each address appears here as soon as it is added.</>
          )
        }
      />
      <Pagination page={page} pageSize={SUBSCRIBER_PAGE_SIZE} total={total} path={PATH} params={params} noun={state === 'left' ? ['person who left', 'people who left'] : ['subscriber', 'subscribers']} />
    </>
  )
}
