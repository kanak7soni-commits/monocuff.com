import Link from 'next/link'
import { formatINR } from '@/lib/money'
import { nearestRupee, type ProductSales } from '@/lib/sales-figures'
import { Count } from '@/ui/Count'
import { StatusChip } from '@/ui/admin/StatusChip'
import { Icon } from '@/ui/Icon'
import { inSentence } from '@/ui/ShopTheLook/words'
import styles from './sales.module.css'

const COLUMNS = ['Sold', 'Returned', 'Amount', 'Stock now'] as const
const rupees = (amount: number) => formatINR(nearestRupee(amount))

/**
 * What each product sold, most first. Each row opens to the product's colours and sizes, as a plain
 * <details>, so it works before the page's code has loaded. On wide screens the columns of the rows and
 * of the tables inside them line up under one heading row; on phones a row takes two lines, and each
 * table has its own headings.
 */
export function ProductsSold({ products }: { products: readonly ProductSales[] }) {
  return (
    <div className={styles.products}>
      <div className={styles.columns} aria-hidden="true">
        <span>Product</span>
        {COLUMNS.map((column) => (
          <span key={column}>{column}</span>
        ))}
      </div>
      <ul className={styles.list}>
        {products.map((product) => (
          <li key={`${product.status ? 'now' : 'was'} ${product.slug}`}>
            <details className={styles.product}>
              <summary className={styles.summary}>
                <span className={styles.name}>
                  <Icon name="chevron-right" size={16} className={styles.mark} />
                  {product.name}
                  {product.status && product.status !== 'active' ? <StatusChip kind="product" status={product.status} /> : null}
                </span>
                <Pieces className={styles.sold} count={product.sold} word="sold" />
                <Pieces className={styles.returned} count={product.returned} word="returned" />
                <span className={`${styles.amount} price`}>{rupees(product.amount)}</span>
                {product.stock === null ? <span className={styles.stock}>No longer in the catalogue</span> : <Pieces className={styles.stock} count={product.stock} word="in stock" />}
              </summary>
              <table className={styles.sizes}>
                <caption className="visually-hidden">{product.name}, by colour and size</caption>
                <colgroup>
                  <col />
                  {COLUMNS.map((column) => (
                    <col key={column} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">Size</th>
                    {COLUMNS.map((column) => (
                      <th key={column} scope="col">
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                {product.colours.map((colour) => (
                  <tbody key={colour.name}>
                    <Row name={colour.name} scope="rowgroup" sales={colour} />
                    {colour.sizes.map((size) => (
                      <Row key={size.size} name={size.size} scope="row" sales={size} />
                    ))}
                  </tbody>
                ))}
              </table>
              {product.status ? (
                <p className={styles.open}>
                  <Link href={`/admin/products/${product.slug}`} prefetch={false}>
                    View {inSentence(product.name)}
                  </Link>
                </p>
              ) : null}
            </details>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** "12 sold": on wide screens the word is only heard, as the heading above says it. */
function Pieces({ count, word, className }: { count: number; word: string; className?: string }) {
  return (
    <span className={[styles.count, count ? null : styles.nil, className].filter(Boolean).join(' ')}>
      <Count n={count} /> <span className={styles.word}>{word}</span>
    </span>
  )
}

function Row({ name, scope, sales }: { name: string; scope: 'row' | 'rowgroup'; sales: Pick<ProductSales, 'sold' | 'returned' | 'amount' | 'stock'> }) {
  const nil = (value: number | null) => (value ? undefined : styles.nil)
  return (
    <tr className={scope === 'rowgroup' ? styles.colour : undefined}>
      <th scope={scope}>{name}</th>
      <td className={nil(sales.sold)}>
        <Count n={sales.sold} />
      </td>
      <td className={nil(sales.returned)}>
        <Count n={sales.returned} />
      </td>
      <td className={nil(sales.amount)}>
        <span className="price">{rupees(sales.amount)}</span>
      </td>
      <td className={nil(sales.stock)}>{sales.stock === null ? 'None' : <Count n={sales.stock} />}</td>
    </tr>
  )
}
