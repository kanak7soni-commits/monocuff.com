import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { recordLeaversAction, removeSubscriberAction } from '@/app/actions/admin/newsletter'
import { countLabel } from '@/lib/admin-format'
import { subscriberSource, type SubscriberRow } from '@/lib/admin-newsletter'
import { dateParam, hrefWith, oneOf, pageParam, param, type SearchParamsRecord } from '@/lib/admin-query'
import { SUBSCRIBER_PAGE_SIZE, listSubscribers, subscriberCounts } from '@/server/admin/newsletter'
import { requireStaff } from '@/server/admin/session'
import { getSettings } from '@/server/site'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { DownloadLink } from '@/ui/admin/DownloadLink'
import { FilterDate, FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { Pagination } from '@/ui/admin/Pagination'
import { Stamp } from '@/ui/admin/Stamp'
import { Chip } from '@/ui/admin/StatusChip'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../_shell/SiteScreen'
import styles from '../_catalogue/catalogue.module.css'
import { AddSubscriber, RecordLeavers } from './AddSubscriber'
import newsletterStyles from './newsletter.module.css'

export const metadata: Metadata = { title: 'Newsletter' }

const PATH = '/admin/newsletter'

/**
 * /admin/newsletter: the people who receive the newsletter, newest first, found by email address
 * and the day they signed up; the list (as filtered) downloaded as a spreadsheet; a person added
 * with how they agreed, marked as unsubscribed, or removed when they ask. Owners and managers (newsletter.manage); assistants are sent to the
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
  const [{ rows, total }, counts, settings] = await Promise.all([listSubscribers({ q, from, to, state, page }), subscriberCounts(), getSettings()])
  const now = new Date()
  const filters = { q, from, to, state }
  const active = [q, from, to, state].filter(Boolean).length
  const download = hrefWith(`${PATH}/export`, {}, filters)
  const noun = state === 'left' ? 'unsubscribed address' : 'subscriber'

  return (
    <>
      <p className={newsletterStyles.where}>
        {settings.menus.footer.newsletter.on ? null : <strong>The newsletter is turned off, so customers cannot sign up.</strong>}{' '}
        The newsletter’s heading, text and on/off setting are in <Link href="/admin/site/menus#menus-footer">Menus and footer</Link>. The tick box at checkout is in{' '}
        <Link href="/admin/settings/policies#setting-newsletterTickOn">Policies</Link>. An address that has unsubscribed is subscribed again only{' '}
        {settings.policies.newsletterTickOn ? 'at checkout, ' : null}in an account that signs in with it or through Add a subscriber.
      </p>
      <div className={newsletterStyles.summary}>
        <p className={newsletterStyles.counts}>
          <span>
            <strong className="num">{counts.subscribed.toLocaleString('en-IN')}</strong> {counts.subscribed === 1 ? 'subscriber' : 'subscribers'}
          </span>
          <span>
            <strong className="num">{counts.recent.toLocaleString('en-IN')}</strong> signed up in the last 30 days
          </span>
          <span>
            <strong className="num">{counts.left.toLocaleString('en-IN')}</strong> unsubscribed
          </span>
        </p>
        {total > 0 ? (
          <DownloadLink
            href={download}
            label={`Download ${active ? 'filtered list' : 'list'} as a spreadsheet`}
            note={`${countLabel(total, noun, state === 'left' ? 'unsubscribed addresses' : 'subscribers')}, ready for a mailing service. Please include each address’s unsubscribe link in every email you send.`}
          />
        ) : null}
        <div className={newsletterStyles.actions}>
          <AddSubscriber />
          <RecordLeavers />
        </div>
      </div>

      <FiltersBar action={PATH} label="Find subscribers" active={active}>
        <FilterSearch name="q" label="Email address" hint="Full or partial address" defaultValue={q} />
        <FilterDate name="from" label="Signed up from" defaultValue={from} />
        <FilterDate name="to" label="Signed up until" defaultValue={to} />
        <FilterSelect
          name="state"
          label="Status"
          allLabel="Subscribed"
          options={[
            { value: 'left', label: 'Unsubscribed' },
            { value: 'all', label: 'All' },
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
          { key: 'where', header: 'Source', width: '14%', cell: (row) => subscriberSource(row.source) },
          {
            key: 'state',
            header: 'Status',
            width: '16%',
            cell: (row) =>
              row.unsubscribedAt ? (
                <span className={styles.state}>
                  <Chip tone="neutral">Unsubscribed</Chip>
                  <Stamp at={row.unsubscribedAt} now={now} />
                </span>
              ) : (
                <Chip tone="positive">Subscribed</Chip>
              ),
          },
          {
            key: 'remove',
            header: 'Actions',
            width: '14rem',
            cell: (row) => (
              <span className={newsletterStyles.rowActions}>
              {row.unsubscribedAt ? null : (
                <ConfirmDialog
                  title={`Mark ${row.email} as unsubscribed?`}
                  confirmLabel="Mark as unsubscribed"
                  pendingLabel="Saving"
                  trigger={{ label: 'Mark as unsubscribed', variant: 'text', hiddenText: `: ${row.email}` }}
                  hidden={{ emails: row.email }}
                  action={recordLeaversAction}
                >
                  <p>The address no longer receives the newsletter. It stays on the list with today’s date, as a record of the request.</p>
                </ConfirmDialog>
              )}
              <ConfirmDialog
                title={`Remove ${row.email}?`}
                confirmLabel={`Remove ${row.email}`}
                pendingLabel="Removing address"
                trigger={{ label: 'Remove', variant: 'text', hiddenText: ` ${row.email}` }}
                hidden={{ email: row.email }}
                action={removeSubscriberAction}
              >
                <p>
                  {row.unsubscribedAt
                    ? 'The address and the record that it unsubscribed will be permanently deleted, so it could be signed up again. Remove it only when the person asks you to delete their details.'
                    : 'The address will be permanently deleted from the newsletter list. This cannot be undone, but the subscriber can sign up again. If the person asked to stop receiving the newsletter, use Mark as unsubscribed, which keeps a record of the request.'}{' '}
                  If you have shared a downloaded list with a mailing service, remove the address there too.
                </p>
              </ConfirmDialog>
              </span>
            ),
          },
        ]}
        empty={
          active ? (
            'No subscribers match these filters.'
          ) : (
            <>No subscribers yet. Customers can sign up in the footer, at checkout or in their account.</>
          )
        }
      />
      <Pagination page={page} pageSize={SUBSCRIBER_PAGE_SIZE} total={total} path={PATH} params={params} noun={state === 'left' ? ['unsubscribed address', 'unsubscribed addresses'] : ['subscriber', 'subscribers']} />
    </>
  )
}
