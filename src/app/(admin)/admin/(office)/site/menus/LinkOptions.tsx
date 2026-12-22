'use client'

import { useState } from 'react'
import type { FactOption } from '@/lib/site/facts'
import type { LinkShows, MenuPanel, SiteNavItem } from '@/lib/site/settings'
import type { LinkChoice } from '@/lib/site/links'
import type { PickedProduct } from '@/server/admin/site/products'
import { CropPicker } from '@/ui/admin/CropPicker'
import { LinkField } from '@/ui/admin/LinkField'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { ProductPicker } from '@/ui/admin/ProductPicker'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import styles from './menus.module.css'

const SHOWS: { value: LinkShows; label: string }[] = [
  { value: 'all', label: 'Computers and phones' },
  { value: 'computers', label: 'Computers only' },
  { value: 'phones', label: 'Phones only' },
  { value: 'hidden', label: 'Hidden' },
]

/** Where a link of the menu or the footer shows, or that it is kept hidden. */
export function ShowsField({ id, value, onChange }: { id: string; value: LinkShows | undefined; onChange: (next: LinkShows) => void }) {
  return (
    <Field id={id} label="Visibility">
      {(p) => (
        <Select {...p} value={value ?? 'all'} onChange={(e) => onChange(e.target.value as LinkShows)}>
          {SHOWS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  )
}

const PANELS: { value: MenuPanel['kind']; label: string }[] = [
  { value: 'none', label: 'No panel' },
  { value: 'auto', label: 'With a product chosen automatically' },
  { value: 'product', label: 'With a product you choose' },
  { value: 'photo', label: 'With a photograph' },
]

const EMPTY: { [K in MenuPanel['kind']]: Extract<MenuPanel, { kind: K }> } = {
  none: { kind: 'none' },
  auto: { kind: 'auto' },
  product: { kind: 'product', slug: '' },
  photo: { kind: 'photo', photo: { src: '', alt: '' }, text: '', link: { label: '', href: '' } },
}

export interface PanelFieldsProps {
  /** Names the fields' ids ("nav-men-0"). */
  id: string
  item: SiteNavItem
  onChange: (panel: MenuPanel) => void
  /** The link leads to a category: it opens the automatic panel until the owner chooses. */
  isCategory: boolean
  /** The products chosen in the stored menus, by address. */
  products: Record<string, PickedProduct>
  facts: readonly FactOption[]
  linkChoices: readonly LinkChoice[]
  canUpload: boolean
  /** The server's problems with the panel ("slug", "photo.src", "link.href"). */
  errors: Readonly<Record<string, string>>
}

/** The panel a link of the menu opens on computers: none, or the categories and fabrics with a product or a photograph beside them. */
export function PanelFields({ id, item, onChange, isCategory, products, facts, linkChoices, canUpload, errors }: PanelFieldsProps) {
  const [picked, setPicked] = useState<Record<string, PickedProduct>>({})
  // What was entered for each kind, so that trying another keeps it until the menus are saved.
  const [kept, setKept] = useState<Partial<Record<MenuPanel['kind'], MenuPanel>>>({})
  const panel: MenuPanel = item.panel ?? { kind: isCategory ? 'auto' : 'none' }
  const change = (next: MenuPanel) => {
    setKept((current) => ({ ...current, [next.kind]: next }))
    onChange(next)
  }
  const known = (slug: string): PickedProduct =>
    picked[slug] ?? products[slug] ?? { slug, name: slug, fabricLine: '', price: 0 as PickedProduct['price'], side: 'men', image: null, inShop: false, hiddenWith: null }

  return (
    <>
      <Field id={`${id}-panel`} label="Panel on computers" error={errors.kind}>
        {(p) => (
          <Select {...p} value={panel.kind} onChange={(e) => change(kept[e.target.value as MenuPanel['kind']] ?? EMPTY[e.target.value as MenuPanel['kind']])}>
            {PANELS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>

      {panel.kind === 'product' ? (
        <div className={styles.panel}>
          <ProductPicker
            legend="Product in the panel"
            hint="If the product is not in the shop, the panel shows the first product in the category, or the newest product if the link is not to a category."
            value={panel.slug ? [known(panel.slug)] : []}
            onChange={(list) => {
              const product = list[0]
              if (product) setPicked((current) => ({ ...current, [product.slug]: product }))
              change({ kind: 'product', slug: product?.slug ?? '' })
            }}
            max={1}
            error={errors.slug}
          />
        </div>
      ) : null}

      {panel.kind === 'photo' ? (
        <div className={styles.panel}>
          <PhotoPicker
            legend="Photograph in the panel"
            value={panel.photo.src ? panel.photo : null}
            onChange={(photo) => change({ ...panel, photo: { src: photo?.src ?? '', width: photo?.width, height: photo?.height, alt: photo?.alt ?? '', position: photo?.src === panel.photo.src ? panel.photo.position : undefined } })}
            errors={{ src: errors['photo.src'], alt: errors['photo.alt'] }}
            canUpload={canUpload}
          />
          {panel.photo.src ? (
            <CropPicker
              legend="Crop"
              photo={panel.photo}
              value={panel.photo.position}
              onChange={(position) => change({ ...panel, photo: { ...panel.photo, position } })}
              frames={[{ label: 'In the panel', aspect: 4 / 5 }]}
              error={errors['photo.position']}
            />
          ) : null}
          <Field id={`${id}-panel-text`} label="Text beside the photograph" hint="For example New linen for summer. Up to 60 characters." error={errors.text}>
            {(p) => <TextInput {...p} value={panel.text} maxLength={60} onChange={(e) => change({ ...panel, text: e.target.value })} />}
          </Field>
          <LinkField
            legend="Link under the text"
            value={panel.link}
            onChange={(link) => change({ ...panel, link })}
            linkChoices={linkChoices}
            facts={facts}
            labelMax={32}
            errors={{ label: errors['link.label'], href: errors['link.href'] }}
          />
        </div>
      ) : null}
    </>
  )
}
