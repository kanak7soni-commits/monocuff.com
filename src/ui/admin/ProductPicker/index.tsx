'use client'

import Image from 'next/image'
import { useEffect, useId, useState, useTransition } from 'react'
import { pickerProductsAction } from '@/app/actions/admin/site/products'
import type { PickedProduct } from '@/server/admin/site/products'
import { Button } from '@/ui/Button'
import { Drawer } from '@/ui/Drawer'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Price } from '@/ui/Price'
import { TextInput } from '@/ui/TextInput'
import { RepeatList } from '@/ui/admin/RepeatList'
import styles from './ProductPicker.module.css'

export type { PickedProduct }

export interface ProductPickerProps {
  /** What the products are: "The look", "Gifts", "Shop the story". */
  legend: string
  hint?: string
  /** The products chosen, in order (pickedProducts(slugs) on the server gives their names and photographs). */
  value: readonly PickedProduct[]
  /** The new list; documents keep `products.map((p) => p.slug)`. */
  onChange: (products: PickedProduct[], order: number[]) => void
  min?: number
  max?: number
  /** A problem with the list ("Choose at least 1 piece."), or with one product, by its place: { "2": "…" }. */
  error?: string
  itemErrors?: Readonly<Record<string, string>>
  /** For a form sent as fields: hidden inputs `${name}` (one per product, in order). */
  name?: string
}

/**
 * An ordered list of products from the shop (a home page's look, the gifts, "Shop the story", a
 * shop-the-look row): each with its photograph, name and price, moved up or down or removed as any
 * list (RepeatList), and "Add product", which searches the products in the shop by name, fabric
 * or address as staff type, drafts after those on sale. A product not in the shop is marked so: the
 * shop leaves it out until it is published.
 */
export function ProductPicker({ legend, hint, value, onChange, min = 0, max = 12, error, itemErrors = {}, name }: ProductPickerProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<PickedProduct[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [searching, startSearch] = useTransition()
  const chosen = new Set(value.map((p) => p.slug))

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      startSearch(async () => {
        const answer = await pickerProductsAction(q).catch(() => ({ ok: false as const, message: 'The products could not be loaded. Please try again.' }))
        if (answer.ok) {
          setFound(answer.products)
          setProblem(null)
        } else setProblem(answer.message)
      })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [open, q])

  function add(product: PickedProduct) {
    if (chosen.has(product.slug) || value.length >= max) return
    onChange([...value, product], [...value.map((_, i) => i), -1])
    setOpen(false)
  }

  return (
    <div className={styles.picker}>
      <RepeatList
        legend={legend}
        hint={hint}
        items={value}
        onChange={onChange}
        itemLabel={(p) => p.name}
        min={min}
        max={max}
        error={error}
        empty="No products added yet."
        render={(product, index) => (
          <div className={styles.product}>
            <span className={styles.thumb}>
              {product.image ? <Image src={product.image.src} alt="" width={product.image.width} height={product.image.height} sizes="64px" quality={60} className={styles.thumbImage} /> : null}
            </span>
            <span className={styles.details}>
              <span className={styles.name}>{product.name}</span>
              <span className={styles.meta}>{product.fabricLine}</span>
              <Price amount={product.price} size="sm" />
              {!product.inShop ? <span className={styles.problem}>Not in the shop, so customers do not see it here.</span> : product.hiddenWith ? <span className={styles.problem}>In {product.hiddenWith}, which is hidden from the shop, so customers do not see it here.</span> : null}
              {itemErrors[String(index)] ? (
                <span className={styles.problem} role="alert">
                  <Icon name="alert" size={16} /> {itemErrors[String(index)]}
                </span>
              ) : null}
            </span>
            {name ? <input type="hidden" name={name} value={product.slug} /> : null}
          </div>
        )}
      />
      {value.length < max ? (
        <Button type="button" variant="secondary" onClick={() => setOpen(true)} icon={<Icon name="plus" size={16} />} aria-haspopup="dialog">
          Add product
        </Button>
      ) : null}
      <Drawer open={open} onClose={() => setOpen(false)} title="Add product" subtitle={legend} side="bottom" width={560}>
        <Field id={`${id}-q`} label="Search products" hint="By name, fabric or web address. Products that are not published yet are marked.">
          {(p) => (
            <TextInput
              {...p}
              type="search"
              value={q}
              autoComplete="off"
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault()
              }}
            />
          )}
        </Field>
        <p className={styles.count} aria-live="polite">
          {searching && !found ? 'Searching.' : found ? (found.length === 1 ? '1 product' : `${found.length === 20 ? 'The first 20' : found.length} products`) : ''}
        </p>
        {problem ? (
          <p role="alert" className={styles.problem}>
            {problem}
          </p>
        ) : null}
        <ul className={styles.results}>
          {(found ?? []).map((product) => (
            <li key={product.slug}>
              <button type="button" className={styles.result} disabled={chosen.has(product.slug)} onClick={() => add(product)}>
                <span className={styles.thumb}>
                  {product.image ? <Image src={product.image.src} alt="" width={product.image.width} height={product.image.height} sizes="64px" quality={60} className={styles.thumbImage} /> : null}
                </span>
                <span className={styles.details}>
                  <span className={styles.name}>{product.name}</span>
                  <span className={styles.meta}>{chosen.has(product.slug) ? 'Already added' : product.inShop ? product.fabricLine : `${product.fabricLine}. Not published yet.`}</span>
                </span>
                <Price amount={product.price} size="sm" />
              </button>
            </li>
          ))}
        </ul>
      </Drawer>
    </div>
  )
}
