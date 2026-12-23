'use client'

import { createContext, useContext, useEffect, type ReactNode } from 'react'
import type { Brand } from '@/lib/site/settings'
import type { WordingSettings } from '@/lib/site/wording'

/*
 * The store's name, wordmark and logo, customer care's telephone and the standard wording (Site,
 * Standard wording: the empty bag, the error page, signing in), for Client
 * Components deep inside the page that state them ("New to Stitchford?", "Welcome to Stitchford.", the
 * error page's "contact customer care on +91 22 6900 0418"), from the live settings (Settings,
 * Store details and Contact and legal). The root layout reads them with getSettings() (cached, so
 * every page keeps its static shell) and provides them once, so the sign-in drawer and form, opened
 * from the header, checkout, the wishlist or the track page, never need them passed through each
 * opener.
 *
 * Components with a server parent close by take them as props instead (`brandOf(settings)`).
 */

/** Customer care's telephone: "+91 22 6900 0418", "tel:+912269000418". */
export interface ClientServicesLinks {
  phone: string
  phoneHref: string
}

interface Known {
  brand: Brand
  contact: ClientServicesLinks
  words: WordingSettings
}

const BrandContext = createContext<Known | null>(null)

/**
 * The values last provided in this tab, kept for the global error page: it replaces the root layout
 * (which may have failed reading the settings), so it cannot read them itself, and states these
 * instead of the starting content's once a page has been shown in the tab.
 */
let lastKnown: Known | null = null

export function BrandProvider({ brand, contact, words, children }: Known & { children: ReactNode }) {
  const value = { brand, contact, words }
  useEffect(() => {
    lastKnown = { brand, contact, words }
  }, [brand, contact, words])
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>
}

function useKnown(): Known {
  const known = useContext(BrandContext)
  if (!known) throw new Error('useBrand, useClientServices and useWording need a BrandProvider (the root layout gives one).')
  return known
}

/** The store's name, wordmark and logo now. Render inside the root layout (or a BrandProvider). */
export function useBrand(): Brand {
  return useKnown().brand
}

/** Customer care's telephone now. */
export function useClientServices(): ClientServicesLinks {
  return useKnown().contact
}

/** The standard wording now, its facts filled in. */
export function useWording(): WordingSettings {
  return useKnown().words
}

/** What the last BrandProvider gave, or null before any page has been drawn (the global error page). */
export function lastKnownBrand(): Known | null {
  return lastKnown
}
