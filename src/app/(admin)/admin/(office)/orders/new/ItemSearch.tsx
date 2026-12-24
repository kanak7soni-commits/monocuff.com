'use client'

import Image from 'next/image'
import { useEffect, useState, type Ref } from 'react'
import { searchItemsAction } from '@/app/actions/admin/orders'
import { countLabel } from '@/lib/admin-format'
import type { ItemsFound, OfficeItem } from '@/server/admin/order-items'
import { noAnswer } from '@/ui/admin/no-answer'
import { Button } from '@/ui/Button'
import { Drawer } from '@/ui/Drawer'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Price } from '@/ui/Price'
import { TextInput } from '@/ui/TextInput'
import { useSending } from '@/ui/useSending'
import styles from './new-order.module.css'

/** The items on sale as staff type a name, colour or SKU, each with its sizes and what is in stock: a size pressed goes into the order. */
export function ItemSearch({ ref, inOrder, onAdd }: { /** The button that opens it. */ ref?: Ref<HTMLButtonElement>; /** How many of each size the order already has. */ inOrder: ReadonlyMap<number, number>; onAdd: (item: OfficeItem) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [answered, setAnswered] = useState<ItemsFound | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [, startSearch] = useSending()
  const added = [...inOrder.values()].reduce((n, quantity) => n + quantity, 0)

  useEffect(() => {
    if (!open || !q.trim()) return
    let current = true
    const timer = window.setTimeout(() => {
      startSearch(async () => {
        const answer = await searchItemsAction(q).catch((error: unknown) => noAnswer(error, 'The items could not be loaded. Please try again.'))
        if (!current) return
        setAnswered(answer.ok ? answer : null)
        setProblem(answer.ok ? null : answer.message)
      })
    }, 250)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [open, q, startSearch])

  const found = q.trim() ? answered : null
  const items = found?.items ?? []
  const groups = [...new Set(items.map((i) => `${i.productId}:${i.colourId}`))].map((key) => items.filter((i) => `${i.productId}:${i.colourId}` === key))

  return (
    <>
      <Button ref={ref} type="button" variant="secondary" onClick={() => setOpen(true)} icon={<Icon name="plus" size={16} />} aria-haspopup="dialog">
        Add item
      </Button>
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title="Add items"
        side="bottom"
        width={560}
        footer={
          <Button type="button" fullWidth onClick={() => setOpen(false)}>
            {added ? `Continue with ${countLabel(added, 'item')}` : 'Close'}
          </Button>
        }
      >
        <Field id="new-order-search" label="Search items" hint="By name, fabric, colour or SKU.">
          {(p) => (
            <TextInput
              {...p}
              type="search"
              value={q}
              autoComplete="off"
              data-autofocus
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault()
              }}
            />
          )}
        </Field>
        <p className={styles.count} aria-live="polite">
          {!found
            ? ''
            : !groups.length
              ? 'No items in the shop match this search.'
              : found.more
                ? `The first ${countLabel(groups.length, 'result')}. To find another item, enter more of its name, its colour or its SKU.`
                : countLabel(groups.length, 'result')}
        </p>
        {problem ? (
          <p role="alert" className={styles.problem}>
            {problem}
          </p>
        ) : null}
        <ul className={styles.results}>
          {groups.map((sizes) => {
            const item = sizes[0]!
            return (
              <li key={`${item.productId}:${item.colourId}`} className={styles.result}>
                <Image src={item.image.src} alt="" width={96} height={120} sizes="56px" quality={60} className={styles.thumb} />
                <div className={styles.text}>
                  <p className={styles.name}>{item.name}</p>
                  <p className={styles.meta}>{item.colourName}</p>
                  <Price amount={item.price} size="sm" />
                  <ul className={styles.sizes} aria-label={`Sizes of ${item.name.replace(/^The /, 'the ')}, ${item.colourName}`}>
                    {sizes.map((size) => {
                      const taken = inOrder.get(size.variantId) ?? 0
                      const none = size.stock <= taken
                      return (
                        <li key={size.variantId}>
                          {/* Not `disabled`: the last one added would take the focus with it. */}
                          <button type="button" className={styles.size} aria-disabled={none || undefined} onClick={() => (none ? undefined : onAdd(size))}>
                            <span>{size.sizeLabel.replace(/^Size /, '')}</span>
                            <span className={styles.meta}>{size.stock === 0 ? 'Out of stock' : `${size.stock} in stock`}</span>
                            {taken ? <span className={styles.taken}>{taken} added</span> : null}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              </li>
            )
          })}
        </ul>
      </Drawer>
    </>
  )
}
