import { Suspense, type ReactNode } from 'react'
import { offeredMethods } from '@/lib/pay-methods'
import { returnTerms } from '@/lib/return-terms'
import type { ShopScope } from '@/lib/sides'
import type { MenusSettings } from '@/lib/site/settings'
import { getShopChoices } from '@/server/shop-choices'
import { getShopStatus } from '@/server/shop-status'
import { getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { shopLink } from '@/server/standing-collections'
import { BagDrawer, BagProvider } from '@/ui/BagDrawer'
import { ShopChoicesProvider } from '@/ui/ShopChoices'
import { ShopStatusProvider } from '@/ui/ShopStatus'
import { StaffBar } from '@/ui/ShopStatus/StaffBar'
import { SiteFooter } from '@/ui/SiteFooter'
import { SiteHeader } from '@/ui/SiteHeader'
import { DeferPath, ShopScopeProvider } from '@/ui/SideSwitch/side'
import { ToastRegion } from '@/ui/Toast'
import { Typeset } from '@/ui/Typeset'
import styles from './ShopFrame.module.css'

export interface ShopFrameProps {
  children: ReactNode
  /**
   * For a page served at many addresses (the 404 page): the header follows the address only once
   * the page has hydrated, so its cached HTML never claims a section or side it is not showing.
   */
  deferPath?: boolean
  /** The shop's scope when it is not the live one (the office's preview of a side turned off or on, spec/SIDES.md §20.8). */
  scope?: ShopScope
  /** The menus and footer when they are not the live ones (the office's preview of a draft of them, `menusOnShop`). */
  menus?: MenusSettings
}

/**
 * Every shop page's frame: "Skip to content", the site header, <main id="main">, the footer,
 * the bag drawer (BagProvider, so any page can call useBag().openBag) and the toast region.
 * Used by the (shop) layout and by the 404 page, which renders outside that layout.
 */
export function ShopFrame({ children, deferPath = false, scope, menus }: ShopFrameProps) {
  const frame = <Frame scope={scope} menus={menus}>{children}</Frame>
  return deferPath ? <DeferPath>{frame}</DeferPath> : frame
}

async function Frame({ children, scope: given, menus }: { children: ReactNode; scope?: ShopScope; menus?: MenusSettings }) {
  // The shop's scope is in the static shell (it reads no request); the Client Components under the
  // frame (the menus, search, the bag drawer) take it from <ShopScopeProvider>, never from the cookie.
  const [{ policies, contact }, live, status, choices] = await Promise.all([getSettings(), getShopScope(), getShopStatus(), getShopChoices()])
  const scope = given ?? live
  const shop = await shopLink(scope.only ?? 'men', scope)
  return (
    <ShopScopeProvider scope={scope}>
    <ShopStatusProvider status={status.mode === 'open' && !status.planned ? null : status}>
    <ShopChoicesProvider choices={choices}>
    <BagProvider
      promises={{
        returnTerms: returnTerms(policies),
        payMethods: offeredMethods(policies),
        upiMaxPerTransaction: policies.upiMaxPerTransaction,
        shop,
      }}
    >
      <div className={styles.frame}>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        {/* Only staff see the shop while it is closed (src/proxy.ts), so the bar is drawn only then. */}
        {status.mode === 'closed' ? (
          <Suspense fallback={null}>
            <StaffBar />
          </Suspense>
        ) : null}
        <SiteHeader scope={scope} menus={menus} />
        {/* The bag, the search and the items of a collection come by script; a page to read does without. */}
        <noscript>
          <p className={styles.noscript}>
            To shop online, please enable JavaScript in your browser and reload this page, or call customer care on{' '}
            <Typeset text={`${contact.clientServices.phone}.`} />
          </p>
        </noscript>
        <main id="main" className={styles.main}>
          {children}
        </main>
        <SiteFooter menus={menus} />
      </div>
      <Suspense fallback={null}>
        <BagDrawer />
      </Suspense>
      <ToastRegion />
    </BagProvider>
    </ShopChoicesProvider>
    </ShopStatusProvider>
    </ShopScopeProvider>
  )
}
