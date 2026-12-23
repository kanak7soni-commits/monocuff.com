import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { checkPinAction } from '@/app/actions/checkout'
import { pageMetadata } from '@/lib/metadata'
import { normaliseMobile } from '@/server/auth'
import { getCart } from '@/server/cart'
import { codBlocked } from '@/server/cod-blocks'
import { getCheckoutDefaults, getDeliveryTotals } from '@/server/checkout-defaults'
import { NETBANKING_BANKS } from '@/server/payments/types'
import { mobileNumberHint, sendsOnWhatsapp } from '@/server/senders/updates'
import { readShopStatus } from '@/server/shop-status'
import { getSettings } from '@/server/site'
import { cardNames, withoutCash } from '@/lib/pay-methods'
import { returnTerms } from '@/lib/return-terms'
import { signInHref } from '@/lib/sign-in'
import { shopRules } from '@/lib/shop-rules'
import { Button } from '@/ui/Button'
import { Notice } from '@/ui/Notice'
import { ShopStatusNotice } from '@/ui/ShopStatus'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import { CheckoutForm } from './CheckoutForm'
import { EmptyBagRedirect } from './EmptyBag'
import styles from './checkout-page.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Checkout',
    description: 'Enter your contact and delivery details, choose a payment method and place your order.',
    path: '/checkout',
    noIndex: true,
    store: settings.store,
  })
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * Checkout (Checkout and MCheckout boards): one page with three numbered sections (contact,
 * delivery, payment) and the order summary beside it from 1080 px, or behind "Show order
 * summary" on smaller screens. Everything here reads the shopper's bag and details, so it
 * streams inside Suspense behind a placeholder of the same shape.
 */
export default function CheckoutPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<CheckoutPlaceholder />}>
      <CheckoutContent searchParams={searchParams} />
    </Suspense>
  )
}

async function CheckoutContent({ searchParams }: { searchParams: SearchParams }) {
  // Delivery dates depend on the time of the request.
  await connection()
  const [cart, defaults, query, settings] = await Promise.all([getCart(), getCheckoutDefaults(), searchParams, getSettings()])
  if (cart.lines.length === 0) return <EmptyBagRedirect />

  // While the shop is not taking orders, the message stands in for the form (placing one is refused too).
  const status = await readShopStatus()
  if (status.mode !== 'open') {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>Checkout</h1>
        <div className={styles.empty}>
          <ShopStatusNotice status={status} />
          <Button href="/bag" variant="secondary">
            Back to bag
          </Button>
        </div>
      </div>
    )
  }

  // Nor while the bag is past a limit of an order (Settings, Policies): what to change, as in the bag.
  if (cart.refusal) {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>Checkout</h1>
        <div className={styles.empty}>
          <Notice tone="info">
            <Typeset text={cart.refusal} />
          </Notice>
          <Button href="/bag" variant="secondary">
            Back to bag
          </Button>
        </div>
      </div>
    )
  }

  // Orders may need an account (Settings, Policies): signing in comes first, and returns here.
  if (!settings.policies.guestOn && !defaults.userId) {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>Checkout</h1>
        <div className={styles.empty}>
          <p>Please sign in or create an account to place your order. Your bag will be saved.</p>
          <Button href={signInHref('/checkout')}>Sign in</Button>
          <Button href="/bag" variant="secondary">
            Back to bag
          </Button>
        </div>
      </div>
    )
  }

  // The limits, fees and promises shown are the store's live settings; placing the order checks the same ones.
  const rules = shopRules(settings)
  if (await codBlocked([normaliseMobile(defaults.mobile), defaults.email])) rules.payMethods = withoutCash(rules.payMethods)
  const pin = defaults.address?.pin
  const [totalsByMethod, pinInfo] = await Promise.all([getDeliveryTotals(cart, rules), pin ? checkPinAction(pin) : null])
  const asked = typeof query.pay === 'string' ? query.pay : null
  // A ?pay= the shop does not offer (an old link's "emi") starts with the first method, as no ?pay= does.
  const initialMethod = rules.payMethods.find((m) => m === asked) ?? null

  return (
    <CheckoutForm
      // A shopper who signs in part-way starts again from their saved details.
      key={defaults.userId ?? 'guest'}
      cart={cart}
      totalsByMethod={totalsByMethod}
      defaults={defaults}
      initialPin={pinInfo?.ok ? pinInfo : null}
      initialMethod={initialMethod}
      netbankingBanks={[...NETBANKING_BANKS]}
      now={new Date().toISOString()}
      rules={rules}
      words={{
        returnTerms: returnTerms(settings.policies),
        newsletter:
          settings.menus.footer.newsletter.on && settings.policies.newsletterTickOn
            ? { title: settings.menus.footer.newsletter.title, text: settings.menus.footer.newsletter.text }
            : null,
        whatsapp: sendsOnWhatsapp(settings),
        mobileHint: mobileNumberHint(settings),
        instructions: settings.policies.deliveryNotesOn,
        gstin: settings.policies.gstinOn,
        cards: cardNames(settings.menus.footer.acceptedPayments),
      }}
    />
  )
}

/** The page's shape while the bag and details load: the phone summary bar, the title and quiet blocks. */
function CheckoutPlaceholder() {
  return (
    <div aria-busy="true">
      <div className={styles.barPlaceholder}>
        <Skeleton width={170} height={16} />
        <Skeleton width={80} height={16} />
      </div>
      <div className={styles.page}>
        <h1 className={styles.title}>Checkout</h1>
        <div className={styles.layout}>
          <div className={styles.placeholderForm}>
            <Skeleton width={200} height={28} />
            <div className={styles.placeholderPair}>
              <Skeleton height={48} />
              <Skeleton height={48} />
            </div>
            <Skeleton width="60%" height={20} />
            <Skeleton width="55%" height={20} />
            <Skeleton width={200} height={28} />
            <Skeleton height={48} />
            <Skeleton height={48} />
            <Skeleton height={48} />
          </div>
          <div className={styles.placeholderAside}>
            <Skeleton height={420} />
          </div>
        </div>
      </div>
    </div>
  )
}
