'use client'

import { createContext, useContext, useEffect, type ReactNode } from 'react'
import type { Brand } from '@/lib/site/settings'

/*
 * The store's name and wordmark, and client services' telephone and WhatsApp links, for Client
 * Components deep inside the page that state them ("New to monocuff?", "Welcome to monocuff.", the
 * error page's "contact client services on +91 22 6900 0418"), from the live settings (Settings,
 * Store details and Contact and legal). The root layout reads them with getSettings() (cached, so
 * every page keeps its static shell) and provides them once, so the sign-in drawer and form, opened
 * from the header, checkout, the wishlist or the track page, never need them passed through each
 * opener.
 *
 * Components with a server parent close by take them as props instead (`brandOf(settings)`).
 */

/** Client services, as links: "+91 22 6900 0418", "tel:+912269000418", "https://wa.me/912269000418". */
export interface ClientServicesLinks {
  phone: string
  phoneHref: string
  whatsappHref: string
}

interface Known {
  brand: Brand
  contact: ClientServicesLinks
}

const BrandContext = createContext<Known | null>(null)

/**
 * The values last provided in this tab, kept for the global error page: it replaces the root layout
 * (which may have failed reading the settings), so it cannot read them itself, and states these
 * instead of the starting content's once a page has been shown in the tab.
 */
let lastKnown: Known | null = null

export function BrandProvider({ brand, contact, children }: { brand: Brand; contact: ClientServicesLinks; children: ReactNode }) {
  const value = { brand, contact }
  useEffect(() => {
    lastKnown = { brand, contact }
  }, [brand, contact])
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>
}

function useKnown(): Known {
  const known = useContext(BrandContext)
  if (!known) throw new Error('useBrand and useClientServices need a BrandProvider (the root layout gives one).')
  return known
}

/** The store's name and wordmark now. Render inside the root layout (or a BrandProvider). */
export function useBrand(): Brand {
  return useKnown().brand
}

/** Client services' telephone and WhatsApp links now. */
export function useClientServices(): ClientServicesLinks {
  return useKnown().contact
}

/** What the last BrandProvider gave, or null before any page has been drawn (the global error page). */
export function lastKnownBrand(): Known | null {
  return lastKnown
}
