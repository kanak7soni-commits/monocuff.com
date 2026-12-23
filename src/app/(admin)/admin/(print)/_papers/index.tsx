import Link from 'next/link'
import type { ReactNode } from 'react'
import { PrintButton } from '@/app/(print)/invoice/[number]/PrintButton'
import { streetLines, townAndState } from '@/lib/address'
import { countLabel } from '@/lib/admin-format'
import { listed } from '@/lib/pay-methods'
import { formatMobile } from '@/server/auth'
import type { AddressSnapshot } from '@/server/db/schema'
import { Notice } from '@/ui/Notice'
import styles from './papers.module.css'

/** What stands above a printed paper on screen: the way back and Print. Neither is printed. */
export function PaperBar({
  numbers,
  what,
  printable,
  choice,
}: {
  numbers: readonly string[]
  /** "3 packing slips" */
  what: string
  printable: boolean
  /** What can be chosen of the paper, beside Print. */
  choice?: ReactNode
}) {
  const one = numbers.length === 1 ? numbers[0] : null
  return (
    <div className={styles.bar}>
      <Link href={one ? `/admin/orders/${one}` : '/admin/orders'} className={styles.back}>
        {one ? `Back to order ${one}` : 'Back to orders'}
      </Link>
      <p className={styles.what}>{what}</p>
      {choice}
      {printable ? <PrintButton /> : null}
    </div>
  )
}

/** Says on screen which of the orders asked for have nothing to print, so none is missed. */
export function LeftOut({ numbers, why }: { numbers: readonly string[]; why: string }) {
  return numbers.length ? (
    <Notice tone="info" className={styles.leftOut}>
      {countLabel(numbers.length, 'order')} left out: {listed(numbers, 'and')}. {why}
    </Notice>
  ) : null
}

/** When there is nothing to print. */
export function NothingToPrint({ title, children }: { title: string; children: string }) {
  return (
    <div className={styles.nothing}>
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  )
}

/** Where a parcel goes, one line under another, the PIN code large enough to sort by. */
export function PostalAddress({ address, mobile, large = false }: { address: AddressSnapshot; mobile?: string; large?: boolean }) {
  return (
    <p className={large ? `${styles.address} ${styles.large}` : styles.address}>
      <strong className={styles.name}>{address.fullName}</strong>
      {streetLines(address).map((line) => (
        <span key={line}>{line}</span>
      ))}
      {address.landmark ? <span>Landmark: {address.landmark}</span> : null}
      {address.line1 ? (
        <span>
          {townAndState(address)} <span className={`${styles.pin} num`}>{address.pin}</span>
        </span>
      ) : null}
      {mobile ? (
        <span>
          Mobile <span className="num">{formatMobile(mobile)}</span>
        </span>
      ) : null}
    </p>
  )
}
