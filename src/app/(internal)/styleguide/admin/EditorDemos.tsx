'use client'

import { useMemo, useState } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import { checkCopy } from '@/lib/site/copy-checks'
import { announcementFields } from '@/lib/site/copy-fields'
import { factOptions, startingFacts } from '@/lib/site/facts'
import { startingSettings } from '@/lib/site/starting-settings'
import type { HistoryRow } from '@/lib/site/versions'
import { AdminSection } from '@/ui/admin/AdminSection'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { DraftBar } from '@/ui/admin/DraftBar'
import { FactsMenu } from '@/ui/admin/FactsMenu'
import { LinkField, type LinkValue } from '@/ui/admin/LinkField'
import { PhotoPicker, type PickedPhoto } from '@/ui/admin/PhotoPicker'
import { ProductPicker, type PickedProduct } from '@/ui/admin/ProductPicker'
import { RepeatList } from '@/ui/admin/RepeatList'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { LINK_CHOICES } from './link-choices'
import styles from './admin-styleguide.module.css'

type DemoAction = (previous: AdminResult | null, form: FormData) => Promise<AdminResult>

const FACTS = factOptions(startingFacts)

const HISTORY: HistoryRow[] = [
  { id: 4, version: 4, label: 'Published', when: 'Today, 3:40 pm', by: 'Priya Nair', sentence: 'Version 4, published today at 3:40 pm by Priya Nair', mark: 'In the shop', current: true },
  { id: 3, version: 3, label: 'Draft', when: 'Today, 11:05 am', by: 'Arjun Shah', sentence: 'Version 3, a draft saved today at 11:05 am by Arjun Shah', mark: null, current: false },
  { id: 2, version: 2, label: 'Published', when: 'Tuesday 27 October, 9:12 am', by: 'Arjun Shah', sentence: 'Version 2, published on Tuesday 27 October at 9:12 am by Arjun Shah', mark: null, current: false },
  { id: 1, version: 1, label: 'Published: Starting content', when: '21 October, 6:00 pm', by: 'Initial setup', sentence: 'Version 1, published on 21 October at 6 pm when the shop was loaded', mark: null, current: false },
]

const PRODUCTS: PickedProduct[] = [
  { slug: 'the-oxford-shirt', name: 'The Oxford Shirt', fabricLine: 'in Oxford cotton', price: 999_00 as PickedProduct['price'], side: 'men', image: { src: '/images/products/the-oxford-shirt/white-front.jpg', width: 1600, height: 2000, alt: '' }, inShop: true, hiddenWith: null },
  { slug: 'the-seersucker-shirt', name: 'The Seersucker Shirt', fabricLine: 'in cotton seersucker', price: 899_00 as PickedProduct['price'], side: 'men', image: null, inShop: false, hiddenWith: null },
]

/** The site editors' shared parts, each in a working state, for /styleguide/admin. */
export function EditorDemos({ demoAction }: { demoAction: DemoAction }) {
  const [links, setLinks] = useState<LinkValue[]>([
    { label: 'Delivery', href: '/help/delivery' },
    { label: 'Returns & exchanges', href: '/help/returns' },
    { label: 'Size guide', href: '/help/size-guide' },
  ])
  const [link, setLink] = useState<LinkValue>({ label: 'Size guide', href: '/help/size-guid' })
  const [photo, setPhoto] = useState<PickedPhoto | null>({ src: '/images/products/the-oxford-shirt/sky-front.jpg', alt: 'The Oxford Shirt in sky, laid flat, seen from the front' })
  const [products, setProducts] = useState<PickedProduct[]>(PRODUCTS)
  const [line, setLine] = useState('Free returns within {{returnDays}} days. Click here to read more!')
  const notes = useMemo(() => checkCopy(announcementFields({ ...startingSettings.announcement, text: line }), { facts: startingFacts }).notes, [line])

  return (
    <>
      <AdminSection title="RepeatList" description="Rows with Move up, Move down and Remove (with Undo); Add moves focus into the new row; every change is announced.">
        <RepeatList
          legend="Footer links"
          hint="Up to 6 links, in the order the footer shows them."
          items={links}
          onChange={(next) => setLinks(next)}
          itemLabel={(l, i) => l.label || `Link ${i + 1}`}
          newItem={() => ({ label: '', href: '' })}
          addLabel="Add a link"
          max={6}
          render={(item, index, update) => <LinkField legend={`Link ${index + 1}`} value={item} onChange={update} linkChoices={LINK_CHOICES} labelMax={48} />}
        />
      </AdminSection>

      <AdminSection title="LinkField" description="Words, and what they open: chosen by name from a list with a search box, or another address. An address with no page is said at once (here /help/fitings).">
        <LinkField legend="Button" value={link} onChange={setLink} linkChoices={LINK_CHOICES} labelMax={32} errors={{ href: 'There is no page at /help/fitings. Check the address, or choose a page from the list.' }} />
      </AdminSection>

      <AdminSection title="FactsMenu and CopyNotes" description="Insert from Settings at the cursor; house-style notes as staff type (they never stop saving).">
        <div className={styles.editorStack}>
          <Field id="demo-line" label="Full text" hint="Try Insert from Settings.">
            {(p) => <TextInput {...p} value={line} onChange={(e) => setLine(e.target.value)} />}
          </Field>
          <FactsMenu facts={FACTS} target="demo-line" />
          <CopyNotes notes={notes} labelFor={(path) => (path === 'link.href' ? 'Link address' : 'Full text')} problems={[{ path: 'link.href', message: 'There is no page at /help/fitings.' }]} />
        </div>
      </AdminSection>

      <AdminSection title="PhotoPicker" description="Choose from the library or upload in place (signed-in staff only), with this use's description.">
        <PhotoPicker legend="Hero photograph" value={photo} onChange={setPhoto} canUpload optional errors={{ alt: photo && photo.alt.length < 15 ? 'Describe the photograph in a little more detail: who or what, the colour and the view.' : undefined }} />
      </AdminSection>

      <AdminSection title="ProductPicker" description="An ordered list of products from the shop; a product no longer in the shop is marked.">
        <ProductPicker legend="Shop the look" hint="Up to four products worn in the photograph, in order." value={products} onChange={(next) => setProducts(next)} min={1} max={4} />
      </AdminSection>

      <AdminSection title="VersionHistory" description="Every version kept; Restore asks first and keeps the version it replaces.">
        <VersionHistory versions={HISTORY} of={{ kind: 'document', ref: 'home.men' }} viewHref="/admin/preview/home/men" outcome="The restored version is saved as a draft." restore={{ action: demoAction, hidden: { key: 'home.women', version: '4' } }} />
      </AdminSection>

      <AdminSection title="DraftBar" description="The foot of an editor: the state in words and the one primary action. With drafts (below) and without (Save changes).">
        <form id="demo-draft-form" onSubmit={(e) => e.preventDefault()} className={styles.editorStack}>
          <Field id="demo-draft-title" label="Headline">
            {(p) => <TextInput {...p} name="headline" defaultValue="Layered for the cold" />}
          </Field>
        </form>
        <DraftBar
          form="demo-draft-form"
          version={4}
          edited={false}
          state="Draft saved at 3:40 pm by Arjun Shah, not yet published."
          drafts
          hasDraft
          previewHref="/styleguide/admin"
          pending={false}
          schedule={{ at: null }}
          discard={{ action: demoAction, hidden: { key: 'home.women', version: '4' } }}
        />
        <DraftBar form="demo-draft-form" version={4} edited={false} state="This is the current announcement." drafts={false} pending={false} readOnly="You can view the announcement. Only managers and owners can edit it." />
      </AdminSection>
    </>
  )
}
