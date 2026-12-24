'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { getCartAction } from '@/app/actions/bag'
import type { CartView } from '@/server/cart'
import { broughtAlong, carry } from '@/ui/after-update'
import { BagLine } from '@/ui/BagLine'
import { DiscountCode } from '@/ui/DiscountCode'
import { Drawer } from '@/ui/Drawer'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { OrderSummary } from '@/ui/OrderSummary'
import { Skeleton } from '@/ui/Skeleton'
import { useWhenMoved } from '@/ui/useWhenMoved'
import { BagNotice, BagPromisesContext, CheckoutActions, EmptyBag, UnavailableLines, useBagEditor, useBagDelivery, type BagPromises } from './parts'
import styles from './BagDrawer.module.css'

export { BagNotice, CheckoutActions, EmptyBag, UnavailableLines, useBagEditor, useBagDelivery, type BagDelivery, type BagEditor, type BagPromises } from './parts'

export interface OpenBagOptions {
  /** Shows "Added to your bag" with the green check instead of "Your bag". */
  added?: boolean
}

export interface BagApi {
  /**
   * Opens the bag drawer. Pass the bag returned by an action (addToBagAction) to show it at once;
   * without one the drawer loads the bag itself (getCartAction) behind a quiet placeholder.
   */
  openBag: (cart?: CartView, options?: OpenBagOptions) => void
  closeBag: () => void
}

interface BagState {
  open: boolean
  /** Counts openings, so each one starts without the last one's notices. */
  opened: number
  cart: CartView | null
  added: boolean
  loading: boolean
  loadError: string | null
}

interface BagStore {
  state: BagState
  setCart: (cart: CartView) => void
  retry: () => void
}

const BagApiContext = createContext<BagApi | null>(null)
const BagStoreContext = createContext<BagStore | null>(null)

const CLOSED: BagState = { open: false, opened: 0, cart: null, added: false, loading: false, loadError: null }
const subscribeNothing = () => () => {}

/**
 * Holds the bag drawer's state for the shop layout. Put BagDrawer anywhere inside it. `promises` is
 * what the bag states from the store's live settings (the return window, the UPI limit), read by its
 * server parent.
 */
export function BagProvider({ promises, children }: { promises: BagPromises; children: ReactNode }) {
  const [state, setState] = useState<BagState>(CLOSED)
  const request = useRef(0)
  // How it was opened last, until it is closed: known from the moment it is asked for, before it is drawn.
  const opened = useRef<OpenBagOptions | null>(null)

  const load = useCallback(() => {
    const id = ++request.current
    getCartAction().then(
      (cart) => {
        if (request.current === id) setState((s) => ({ ...s, cart, loading: false, loadError: null }))
      },
      (error: unknown) => {
        if (request.current === id) setState((s) => ({ ...s, loading: false, loadError: oldPage(error) ?? 'We could not load your bag. Please try again.' }))
      },
    )
  }, [])

  const openBag = useCallback(
    (cart?: CartView, options?: OpenBagOptions) => {
      const added = Boolean(options?.added)
      opened.current = { added }
      if (cart) {
        request.current += 1
        setState((s) => ({ open: true, opened: s.opened + 1, cart, added, loading: false, loadError: null }))
        return
      }
      setState((s) => ({ open: true, opened: s.opened + 1, cart: null, added, loading: true, loadError: null }))
      load()
    },
    [load],
  )

  const closeBag = useCallback(() => {
    opened.current = null
    setState((s) => ({ ...s, open: false }))
  }, [])
  const setCart = useCallback((cart: CartView) => {
    if (opened.current) opened.current = { added: false }
    setState((s) => ({ ...s, cart, added: false }))
  }, [])
  const retry = useCallback(() => {
    setState((s) => ({ ...s, loading: true, loadError: null }))
    load()
  }, [load])

  // An item added, or a quantity changed, as a new version of the shop goes online: the page is loaded again, with the bag as it was.
  useEffect(() => {
    const before = broughtAlong<OpenBagOptions>('bag')
    // eslint-disable-next-line react-hooks/set-state-in-effect -- what the browser kept, read after hydration
    if (before) openBag(undefined, before)
    return carry('bag', (leaving) => (leaving ? null : opened.current))
  }, [openBag])

  const api = useMemo(() => ({ openBag, closeBag }), [openBag, closeBag])
  const store = useMemo(() => ({ state, setCart, retry }), [state, setCart, retry])

  return (
    <BagApiContext.Provider value={api}>
      <BagStoreContext.Provider value={store}>
        <BagPromisesContext.Provider value={promises}>{children}</BagPromisesContext.Provider>
      </BagStoreContext.Provider>
    </BagApiContext.Provider>
  )
}

/**
 * `const { openBag } = useBag()`; after addToBagAction: `openBag(result.cart, { added: true })`.
 * Outside a BagProvider it falls back to the full-page bag.
 */
export function useBag(): BagApi {
  const api = useContext(BagApiContext)
  const router = useRouter()
  return useMemo(() => api ?? { openBag: () => router.push('/bag'), closeBag: () => {} }, [api, router])
}

/**
 * The bag drawer from the Bag board: "Added to your bag" (or "Your bag"), the order summary with
 * editable rows, "Go to checkout", "Pay with UPI" within the UPI limit, and the returns promise. Uses the
 * path, so render it inside <Suspense>.
 */
export function BagDrawer() {
  const store = useContext(BagStoreContext)
  const pathname = usePathname()
  // An item can be added while the drawer is still on its way from the server, which draws it
  // closed: it starts that way, so it matches the page it joins, and opens in the next moment.
  const ready = useSyncExternalStore(subscribeNothing, () => true, () => false)
  const { setCart, retry } = store ?? { setCart: () => {}, retry: () => {} }
  const state = ready && store ? store.state : CLOSED
  const { closeBag } = useBag()

  // Following a link out of the drawer (a product name, "View your wishlist") closes it.
  useWhenMoved(pathname, closeBag)

  if (!store) return null

  const cart = state.cart
  const hasItems = Boolean(cart && cart.lines.length > 0)

  return (
    <Drawer
      open={state.open}
      onClose={closeBag}
      closeOnLinkHere
      title={state.added ? 'Added to your bag' : 'Your bag'}
      titleIcon={state.added ? <Icon name="check-circle" size={22} className={styles.addedMark} /> : undefined}
      width={500}
      bodyClassName={styles.body}
      footer={hasItems && cart ? <CheckoutActions totals={cart.totals} lines={cart.lines} refusal={cart.refusal} /> : undefined}
    >
      {!state.open && !cart ? null : state.loading ? (
        <BagSkeleton />
      ) : state.loadError ? (
        <div className={styles.loadError}>
          <p role="alert" className={styles.error}>
            <Icon name="alert" size={16} strokeWidth={1.4} />
            {state.loadError}
          </p>
          <button type="button" className={styles.noticeAction} onClick={retry}>
            Try again
          </button>
        </div>
      ) : (
        <DrawerContents key={state.opened} cart={cart} setCart={setCart} />
      )}
    </Drawer>
  )
}

/** The drawer's body for one opening: notices and the editable summary, or the empty bag. */
function DrawerContents({ cart, setCart }: { cart: CartView | null; setCart: (cart: CartView) => void }) {
  const editor = useBagEditor(cart, setCart)
  const delivery = useBagDelivery(cart?.savedPin)
  const shown = (delivery.remote && cart?.remote) || cart
  return (
    <div className={styles.stack}>
      <BagNotice editor={editor} />
      {cart?.lines.length && shown ? (
        <>
          <OrderSummary
            id="bag-drawer-summary"
            headingLevel={3}
            lines={cart.lines}
            totals={shown.totals}
            discountLabel={shown.discount?.label}
            deliveryLabel={delivery.label}
            freeDeliveryProgress
            freeDeliveryEnds={shown.freeDeliveryEnds}
            offerProgress={shown.nextOffer}
            note={shown.discount?.ends}
            editable
            renderLine={(line) => <BagLine line={line} onChange={editor.onLineChange} />}
            footer={<DiscountCode id="bag-drawer" code={shown.code} codes={shown.codes} onCart={setCart} />}
          />
        </>
      ) : (
        <EmptyBag compact />
      )}
      {/* Pieces whose side is turned off: kept, not counted, not charged (SIDES.md §13.1). */}
      <UnavailableLines cart={cart} editor={editor} id="bag-drawer-unavailable" headingLevel={3} />
    </div>
  )
}

function BagSkeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true">
      <span role="status" className="visually-hidden">
        Loading your bag
      </span>
      <div className={styles.skeletonPanel}>
        <Skeleton width="40%" height={14} />
        {[0, 1].map((row) => (
          <div key={row} className={styles.skeletonRow}>
            <Skeleton width={64} height={80} />
            <Skeleton lines={3} height={12} />
          </div>
        ))}
        <Skeleton lines={3} height={12} />
      </div>
    </div>
  )
}

export interface BagButtonProps {
  /** Items in the bag; null while the count is loading (the button keeps its size). */
  count: number | null
  /**
   * `auto` (default): from 768 px a press opens the bag drawer; on phones, and without JavaScript,
   * it opens the full-page bag. `link`: always the full-page bag (used inside the phone menu).
   */
  mode?: 'auto' | 'link'
  className?: string
}

/** The filled "Bag (2)" control in the header. */
export function BagButton({ count, mode = 'auto', className }: BagButtonProps) {
  const api = useContext(BagApiContext)
  const label = count ? `Bag (${count})` : 'Bag'
  const spoken = count === null ? undefined : count === 0 ? 'Bag, empty' : count === 1 ? 'Bag, 1 item' : `Bag, ${count} items`

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (mode === 'link' || !api) return
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (!window.matchMedia('(min-width: 768px)').matches || window.location.pathname === '/bag') return
    event.preventDefault()
    api.openBag()
  }

  return (
    <Link href="/bag" aria-label={spoken} className={className ? `${styles.bagButton} ${className}` : styles.bagButton} onClick={handleClick}>
      {label}
    </Link>
  )
}
