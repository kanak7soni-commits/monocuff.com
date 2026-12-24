'use client'

import Image from 'next/image'
import { useEffect, useId, useRef, useState } from 'react'
import { namedProductsAction, pickerProductsAction } from '@/app/actions/admin/site/products'
import { countLabel } from '@/lib/admin-format'
import type { PickedProduct } from '@/server/admin/site/products'
import { noAnswer } from '@/ui/admin/no-answer'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Drawer } from '@/ui/Drawer'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Price } from '@/ui/Price'
import { inSentence } from '@/ui/ShopTheLook/words'
import { TextInput } from '@/ui/TextInput'
import { useSending } from '@/ui/useSending'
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

const readNamed = (slugs: string[]) => namedProductsAction(slugs).catch(() => ({ ok: false as const }))
const readProducts = (q: string, from: number) => pickerProductsAction(q, from).catch((error: unknown) => noAnswer(error, 'The products could not be loaded. Please try again.'))

/**
 * An ordered list of products from the shop (a home page's look, the gifts, "Shop the story", a
 * hand-picked collection): each with its photograph, name and price, moved up or down or removed as
 * any list (RepeatList), and "Add products", which searches the products in the shop by name, fabric
 * or address as staff type, twenty at a time, drafts after those on sale. Where more than one more
 * may be added, each has a tick box and those ticked are added together, in the order they were
 * ticked, whatever was searched for meanwhile; where one may, it is added at once. A product not in
 * the shop is marked so: the shop leaves it out until it is published. One the page knows only by its
 * address (./named.ts) is looked up, and shown without a price while it is not found.
 */
export function ProductPicker({ legend, hint, value, onChange, min = 0, max = 12, error, itemErrors = {}, name }: ProductPickerProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [several, setSeveral] = useState(false)
  const [ticked, setTicked] = useState<readonly PickedProduct[]>([])
  const [q, setQ] = useState('')
  const [found, setFound] = useState<{ q: string; products: PickedProduct[]; total: number } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  const [searching, startSearch] = useSending()
  const pickerRef = useRef<HTMLDivElement>(null)
  const resultsRef = useRef<HTMLUListElement>(null)
  /** The products the page knows only by address, as the server answered; null for one not in the catalogue. */
  const [named, setNamed] = useState<Readonly<Record<string, PickedProduct | null>>>({})
  const unknown = value.flatMap((p) => (p.known === false && !(p.slug in named) ? [p.slug] : [])).join(' ')
  /** The latest search asked for: an earlier one that answers late is passed over. */
  const asked = useRef(0)
  const focusFrom = useRef<number | null>(null)
  const chosen = new Set(value.map((p) => p.slug))
  const tickedSlugs = new Set(ticked.map((p) => p.slug))
  const places = max - value.length
  const placesLeft = Math.max(0, places - ticked.length)

  useEffect(() => {
    if (!unknown) return
    let current = true
    const slugs = unknown.split(' ')
    void readNamed(slugs).then((answer) => {
      if (current && answer.ok) setNamed((before) => ({ ...before, ...Object.fromEntries(slugs.map((slug) => [slug, answer.products.find((p) => p.slug === slug) ?? null])) }))
    })
    return () => {
      current = false
    }
  }, [unknown])

  useEffect(() => {
    if (!open) return
    const turn = ++asked.current
    const timer = window.setTimeout(() => {
      startSearch(async () => {
        const answer = await readProducts(q, 0)
        if (turn !== asked.current) return
        if (answer.ok) {
          setFound({ q, products: answer.products, total: answer.total })
          setProblem(null)
        } else setProblem(answer.message)
      })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [open, q, startSearch])

  // After "Show more", focus moves to the first product added below, in case that was the last of them.
  useEffect(() => {
    if (focusFrom.current === null) return
    const rows = [...(resultsRef.current?.children ?? [])].slice(focusFrom.current)
    focusFrom.current = null
    for (const row of rows) {
      const control = row.querySelector<HTMLElement>('input:not(:disabled), button:not(:disabled)')
      if (control) return control.focus()
    }
  }, [found])

  function show() {
    setSeveral(places > 1)
    setTicked([])
    if (q) {
      setQ('')
      setFound(null)
    }
    setOpen(true)
  }

  function showMore() {
    const shown = found?.products ?? []
    const turn = ++asked.current
    startSearch(async () => {
      const answer = await readProducts(q, shown.length)
      if (turn !== asked.current) return
      if (answer.ok) {
        focusFrom.current = shown.length
        setFound({ q, products: [...shown, ...answer.products.filter((product) => !shown.some((other) => other.slug === product.slug))], total: answer.total })
        setProblem(null)
      } else setProblem(answer.message)
    })
  }

  function add(products: readonly PickedProduct[]) {
    if (!products.length || products.length > places) return
    onChange([...value, ...products], [...value.map((_, i) => i), ...products.map(() => -1)])
    setSaid(`${products.length === 1 ? products[0]!.name : countLabel(products.length, 'product')} added.`)
    // Counted among those of the list from now on.
    setTicked([])
    setOpen(false)
  }

  return (
    <div ref={pickerRef} className={styles.picker} tabIndex={-1}>
      <RepeatList
        legend={legend}
        hint={hint}
        items={value}
        onChange={onChange}
        itemLabel={(p) => inSentence(p.name)}
        min={min}
        max={max}
        error={error}
        positions
        empty="No products added yet."
        render={(chosen, index) => {
          const product = (chosen.known === false && named[chosen.slug]) || chosen
          return (
            <div className={styles.product}>
              <Thumb product={product} />
              <span className={styles.details}>
                <span className={styles.name}>{product.name}</span>
                {product.known === false ? null : (
                  <>
                    <span className={styles.meta}>{product.fabricLine}</span>
                    <Price amount={product.price} size="sm" />
                  </>
                )}
                {/* A refusal of the row says the same of a product not in the catalogue. */}
                <Standing product={product} gone={named[product.slug] === null && !itemErrors[String(index)]} />
                {itemErrors[String(index)] ? (
                  <span className={styles.problem} role="alert">
                    <Icon name="alert" size={16} /> {itemErrors[String(index)]}
                  </span>
                ) : null}
              </span>
              {name ? <input type="hidden" name={name} value={product.slug} /> : null}
            </div>
          )
        }}
      />
      {places > 0 ? (
        <Button type="button" variant="secondary" onClick={show} icon={<Icon name="plus" size={16} />} aria-haspopup="dialog">
          {places > 1 ? 'Add products' : 'Add product'}
        </Button>
      ) : null}
      <span role="status" className="visually-hidden">
        {said}
      </span>
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={several ? 'Add products' : 'Add product'}
        subtitle={legend}
        side="bottom"
        width={560}
        returnFocusRef={pickerRef}
        footer={
          several ? (
            <div className={styles.foot}>
              <p className={styles.places} role="status">
                {placesLeft ? `You can add ${countLabel(placesLeft, 'more product')}.` : 'You have reached the maximum number of products.'}
              </p>
              <Button type="button" onClick={() => add(ticked)} disabled={!ticked.length}>
                {ticked.length ? `Add ${countLabel(ticked.length, 'product')}` : 'Add products'}
              </Button>
            </div>
          ) : undefined
        }
      >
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
          {found ? (found.total === 0 ? 'No products match this search.' : found.products.length < found.total ? `${found.products.length} of ${countLabel(found.total, 'product')}` : countLabel(found.total, 'product')) : searching ? 'Searching.' : ''}
        </p>
        {problem ? (
          <p role="alert" className={styles.problem}>
            {problem}
          </p>
        ) : null}
        <ul ref={resultsRef} className={styles.results}>
          {(found?.products ?? []).map((product) => {
            const added = chosen.has(product.slug)
            const line = <Result product={product} added={added} />
            return (
              <li key={product.slug} className={styles.result}>
                {several ? (
                  <Checkbox
                    className={styles.tick}
                    checked={added || tickedSlugs.has(product.slug)}
                    disabled={added || (!placesLeft && !tickedSlugs.has(product.slug))}
                    onChange={(e) => setTicked((before) => (e.target.checked ? [...before, product] : before.filter((other) => other.slug !== product.slug)))}
                    label={line}
                  />
                ) : (
                  <button type="button" className={styles.one} disabled={added} onClick={() => add([product])}>
                    {line}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        {/* Not while another search is on its way: it would add the new search's products to the old one's. */}
        {found && found.q === q && found.products.length < found.total ? (
          <div className={styles.more}>
            <Button type="button" variant="secondary" onClick={showMore} loading={searching} loadingLabel="Loading more">
              Show more
            </Button>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}

function Thumb({ product }: { product: PickedProduct }) {
  return (
    <span className={styles.thumb}>
      {product.image ? <Image src={product.image.src} alt="" width={product.image.width} height={product.image.height} sizes="64px" quality={60} className={styles.thumbImage} /> : null}
    </span>
  )
}

/** Why customers do not see a product of the list: it is not in the catalogue, not published, or in a hidden category. Nothing for one they do. */
function Standing({ product, gone }: { product: PickedProduct; gone: boolean }) {
  if (gone) return <span className={styles.problem}>This product is not in the catalogue, so customers do not see it here. Remove it, or choose another product.</span>
  if (product.known === false) return null
  if (!product.inShop) return <span className={styles.problem}>Not in the shop, so customers do not see it here.</span>
  if (product.hiddenWith) return <span className={styles.problem}>In {product.hiddenWith}, which is hidden from the shop, so customers do not see it here.</span>
  return null
}

/** A product as the search finds it: its photograph, name, fabric and price, and where it stands. */
function Result({ product, added }: { product: PickedProduct; added: boolean }) {
  return (
    <span className={styles.found}>
      <Thumb product={product} />
      <span className={styles.details}>
        <span className={styles.name}>{product.name}</span>{' '}
        <span className={styles.meta}>{added ? 'Already added' : product.inShop ? product.fabricLine : `${product.fabricLine}. Not published yet.`}</span>
      </span>{' '}
      <Price amount={product.price} size="sm" />
    </span>
  )
}
