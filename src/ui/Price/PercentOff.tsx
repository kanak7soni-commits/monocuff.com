'use client'

import type { Paise } from '@/lib/money'
import { useShopChoices } from '@/ui/ShopChoices'
import { discountPercent } from './price'
import styles from './Price.module.css'

/** "14% off" after the was price, while the owner shows it (Settings, Policies): whole percents, rounded down, from 1%. */
export function PercentOff({ amount, was }: { amount: Paise; was: Paise }) {
  const { percentOff } = useShopChoices()
  const percent = percentOff ? discountPercent(amount, was) : null
  if (!percent) return null
  return (
    <>
      <span className="visually-hidden">,</span> <span className={styles.off}>{percent}% off</span>
    </>
  )
}
