import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { rupees } from '@/lib/money'
import { STATES } from '@/lib/states'
import { startingSettings } from '@/lib/site/starting-settings'
import { Accordion } from '@/ui/Accordion'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { Button } from '@/ui/Button'
import { CareSymbol } from '@/ui/CareSymbol'
import { ChalkUnderline } from '@/ui/ChalkUnderline'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Icon, iconNames, type IconName } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { PatternPaper } from '@/ui/PatternPaper'
import { Price } from '@/ui/Price'
import { Radio, RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Select } from '@/ui/Select'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import { SwingTag } from '@/ui/SwingTag'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { ToastCard, ToastRegion } from '@/ui/Toast'
import { Wordmark } from '@/ui/Wordmark'
import { WovenLabel } from '@/ui/WovenLabel'
import { DeliveryChoiceDemo, DrawerDemo, PaymentMethodDemo, StepperDemo, SwitchDemo, TapeDemo, ToastDemo } from './Demos'
import styles from './styleguide.module.css'

export const metadata: Metadata = {
  title: { absolute: 'Components' },
  robots: { index: false, follow: false },
}

/** Internal reference: every wave-one primitive in each state. Not served in production. */
export default function StyleguidePage() {
  if (process.env.NODE_ENV === 'production') notFound()
  // A gallery of components, drawn with the starting content's store (the shop reads the live settings).
  const { store, contact } = startingSettings

  return (
    <>
      <Selvedge />
      <main className={styles.page}>
        <header className={styles.intro}>
          <div>
            <h1 className={styles.title}>Components</h1>
            <p className={styles.subtitle}>The shop&rsquo;s components, shown in each state</p>
          </div>
          <p className={styles.lede}>
            These are the parts every page is built from. Text, links and images change from page to page; structure and
            styles do not. Every control has a visible label and a 2&nbsp;px focus ring, and no state relies on colour alone.
            Touch targets are at least 44&nbsp;px on phones, and at least 24&nbsp;px with space around them on desktop.
          </p>
        </header>

        <Section
          id="selvedge"
          title="The selvedge edge"
          lede="The signature, one per surface: 1 px ink, 2 px poplin, 1 px madras green and 1 px poplin, a cuff’s folded edge and its stitching. It tops every page, the leading edge of drawers and menus, and the footer; never a divider between sections."
        >
          <div className={styles.grid3}>
            <Demo caption="Enlarged 12 times: 1 px ink, 2 px poplin, 1 px madras green, 1 px poplin">
              <div className={styles.edgeEnlarged} />
            </Demo>
            <Demo caption="On the page ground">
              <div className={styles.edgeSample}>
                <Selvedge />
                <Wordmark wordmark={store.wordmark} className={styles.wordmark} />
              </div>
            </Demo>
            <Demo caption="Inverse, on the footer’s dark green">
              <div className={`${styles.edgeSample} ${styles.edgeInverse} inverse`}>
                <Selvedge inverse />
                <Wordmark wordmark={store.wordmark} className={styles.wordmark} />
              </div>
            </Demo>
          </div>
        </Section>

        <Section
          id="buttons"
          title="Buttons"
          lede="One filled ink button per view, for the main action. Other actions are outlined or set as text. Actions are buttons; going to another page is a link styled to match."
        >
          <div className={styles.grid4}>
            <Demo caption="Primary. One per view.">
              <Button fullWidth>Add to bag</Button>
            </Demo>
            <Demo caption="Primary, with keyboard focus: a 2 px ink ring">
              <Button fullWidth className={styles.forceFocus}>
                Add to bag
              </Button>
            </Demo>
            <Demo caption="Loading. The label changes and the button keeps its width.">
              <Button fullWidth loading loadingLabel="Adding…">
                Add to bag
              </Button>
            </Demo>
            <Demo caption="Primary, large, as a link to the next page">
              <Button fullWidth size="lg" href="#buttons" icon={<Icon name="lock" size={16} />}>
                Go to checkout
              </Button>
            </Demo>
            <Demo caption="Secondary, outlined">
              <Button fullWidth variant="secondary" aria-pressed={false} icon={<Icon name="heart" size={18} />}>
                Add to wishlist
              </Button>
            </Demo>
            <Demo caption="Secondary, pressed: the heart fills and the label changes">
              <Button fullWidth variant="secondary" aria-pressed icon={<Icon name="heart-filled" size={18} />}>
                In your wishlist
              </Button>
            </Demo>
            <Demo caption="Text button, for small actions in a list, such as in the bag">
              <div className={styles.textButtonSlot}>
                <Button variant="text" size="lg">
                  Move to wishlist
                </Button>
              </div>
            </Demo>
            <Demo caption="Disabled. Used only when every size is sold out, with Notify me beside it.">
              <Button fullWidth variant="secondary" disabled>
                Sold out
              </Button>
            </Demo>
          </div>
          <div className={`${styles.inversePanel} inverse`}>
            <div className={styles.inverseRow}>
              <p className={styles.inverseText}>Letters from the atelier, a monthly letter about fabric, making and new arrivals.</p>
              <Button variant="inverse" className={styles.forceFocusInverse}>
                Subscribe
              </Button>
            </div>
            <span className={styles.inverseCaption}>
              Inverse, on dark grounds such as the footer, shown with keyboard focus: there the ring turns sprig.
            </span>
          </div>
        </Section>

        <Section
          id="prices"
          title="Prices"
          lede="Every amount is set in the shop font, never the house face, so a price looks the same everywhere. A sale reads “₹47,950, was ₹68,500”: the reduction is stated in words as well as struck through."
        >
          <dl className={styles.specList}>
            <Spec term="Price">
              <Price amount={rupees(68_500)} />
            </Spec>
            <Spec term="Lakh grouping">
              <Price amount={rupees(1_48_000)} />
            </Spec>
            <Spec term="Sale price, card">
              <Price amount={rupees(47_950)} was={rupees(68_500)} />
            </Spec>
            <Spec term="Sale price, compact card">
              <Price amount={rupees(47_950)} was={rupees(68_500)} size="sm" />
            </Spec>
            <Spec term="Sale price, product page">
              <Price amount={rupees(47_950)} was={rupees(68_500)} size="lg" />
              <span className={styles.specNote}>Inclusive of all taxes</span>
            </Spec>
            <Spec term="No charge">
              <Price amount={0} />
            </Spec>
          </dl>
        </Section>

        <div className={styles.split}>
          <Section
            id="woven-labels"
            title="Woven labels"
            lede="Short facts, in capitals on sky, like the label inside a collar. One label per card; product pages may carry two."
            bare
          >
            <dl className={styles.labelList}>
              <dt>
                <WovenLabel>New season</WovenLabel>
              </dt>
              <dd>On cards, for items from Winter 2026</dd>
              <dt>
                <WovenLabel>Low stock</WovenLabel>
              </dt>
              <dd>Always with a sentence: “Only 2 left in M”</dd>
              <dt>
                <WovenLabel tone="sale">Sale</WovenLabel>
              </dt>
              <dd>With the price in red: “₹47,950, was ₹68,500”</dd>
              <dt>
                <WovenLabel>Made in Portugal</WovenLabel>
              </dt>
              <dd>On every product page, above the name</dd>
              <dt>
                <WovenLabel>Hand-finished</WovenLabel>
              </dt>
              <dd>On product pages, for coats finished by hand</dd>
              <dt>
                <WovenLabel size="sm">Gift card</WovenLabel>
              </dt>
              <dd>Small, on compact cards and tiles</dd>
            </dl>
          </Section>

          <Section
            id="swing-tag"
            title="The swing tag"
            lede="Clipped corners and a punched hole. It carries a price only where the price itself is the news: the Sale, gift cards, a price change in the bag."
            bare
          >
            <div className={styles.tagRow}>
              <SwingTag>
                <span className={styles.tagName}>The Chambray Shirt</span>
                <span className={styles.muted}>Light blue, size M</span>
                <Price amount={rupees(899)} was={rupees(1_049)} className={styles.tagPrice} />
                <span className={styles.sale}>14% off</span>
              </SwingTag>
              <SwingTag>
                <span className={styles.tagName}>Gift card</span>
                <span className={styles.muted}>Sent by email, valid for a year</span>
                <Price amount={rupees(25_000)} className={styles.tagPrice} />
              </SwingTag>
            </div>
          </Section>
        </div>

        <Section
          id="fields"
          title="Form fields"
          lede="Labels sit above the field, never inside it. An error says what to do next, in red with an icon, and the field border turns red. Consent boxes are never ticked in advance. The email field is shown with keyboard focus."
        >
          <div className={styles.grid2}>
            <div className={styles.stackWide}>
              <Field id="sg-email" label="Email" hint="For your order confirmation and GST invoice">
                {(field) => (
                  <TextInput
                    {...field}
                    type="email"
                    autoComplete="email"
                    defaultValue="ananya.rao@gmail.com"
                    className={styles.forceFocusField}
                  />
                )}
              </Field>
              <Field id="sg-mobile" label="Mobile number" hint="For delivery updates and the one-time delivery code">
                {(field) => (
                  <TextInput
                    {...field}
                    prefix="+91"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    maxLength={11}
                    defaultValue="98200 41873"
                  />
                )}
              </Field>
              <Field id="sg-pin" label="PIN code" error="Enter a 6-digit PIN code, for example 400050">
                {(field) => (
                  <TextInput
                    {...field}
                    inputMode="numeric"
                    autoComplete="postal-code"
                    maxLength={6}
                    defaultValue="40005"
                    className={styles.narrowField}
                  />
                )}
              </Field>
              <Field id="sg-landmark" label="Landmark" optional>
                {(field) => <TextInput {...field} autoComplete="off" placeholder="Opposite Mehboob Studio" />}
              </Field>
              <Field id="sg-city" label="City" hint="Filled in from your PIN code">
                {(field) => <TextInput {...field} autoComplete="address-level2" defaultValue="Mumbai" disabled />}
              </Field>
            </div>
            <div className={styles.stackWide}>
              <Field id="sg-state" label="State">
                {(field) => (
                  <Select {...field} autoComplete="address-level1" defaultValue="Maharashtra">
                    {STATES.map((state) => (
                      <option key={state.code} value={state.name}>
                        {state.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field id="sg-reason" label="Reason for return" error="Choose a reason for returning the Pinafore">
                {(field) => (
                  <Select {...field} name="reason" defaultValue="">
                    <option value="" disabled />
                    {['Too big', 'Too small', 'Length not right', 'Fabric or colour not as expected', 'Faulty or damaged', 'Arrived too late', 'Changed my mind'].map(
                      (reason) => (
                        <option key={reason}>{reason}</option>
                      ),
                    )}
                  </Select>
                )}
              </Field>
              <fieldset className={styles.stack}>
                <legend className={styles.legend}>Billing address</legend>
                <Radio name="sg-billing" value="same" label="Same as the delivery address" defaultChecked />
                <Radio name="sg-billing" value="different" label="Use a different billing address" />
              </fieldset>
              <div className={`${styles.stack} ${styles.ruled}`}>
                <Checkbox
                  name="sg-letters"
                  label="Send me Letters from the atelier, a monthly email about fabric, making and new arrivals."
                  hint="You can unsubscribe at any time."
                />
                <Checkbox name="sg-whatsapp" label="Send me order updates on WhatsApp" />
                <Checkbox name="sg-gift" label="Wrap as a gift, with a handwritten card and no prices inside" defaultChecked />
                <Checkbox
                  name="sg-store-card"
                  label="Store this card securely for future orders."
                  hint="Available once you sign in."
                  disabled
                />
              </div>
              <Field
                id="sg-note"
                label="Gift note"
                optional
                hint="Written by hand on a card. No prices are included in the parcel."
              >
                {(field) => <Textarea {...field} name="note" rows={3} maxLength={200} defaultValue="Happy Diwali. With love, Ananya." />}
              </Field>
            </div>
          </div>
        </Section>

        <div className={styles.split}>
          <Section
            id="delivery"
            title="Delivery choice"
            lede="A radio list in one ruled box. The service and its date come first and the price sits on the right. A delivery that costs nothing reads Free."
            bare
          >
            <DeliveryChoiceDemo />
            <RadioCardGroup legend="Pickup date" error="Choose a pickup date for the Pinafore">
              {['Tuesday 27 October', 'Wednesday 28 October', 'Thursday 29 October'].map((day) => (
                <RadioCard key={day} name="sg-pickup" value={day} title={day} description="10 am to 6 pm" />
              ))}
            </RadioCardGroup>
            <span className={styles.cap}>
              Request pickup was pressed before a date was chosen. The box turns red and the reason is announced.
            </span>
          </Section>
          <Section
            id="payment"
            title="Payment method"
            lede="UPI comes first. Each method opens in place. Cash on delivery stays in the list when it cannot be used, with the reason."
            bare
          >
            <PaymentMethodDemo />
          </Section>
        </div>

        <div className={styles.split}>
          <Section
            id="switch"
            title="Switch"
            lede="For a setting that applies at once, such as a filter. The track fills with ink when it is on; the label always names what it turns on."
            bare
          >
            <SwitchDemo />
          </Section>
          <Section
            id="quantity"
            title="Quantity"
            lede="Minus, the quantity and plus, with 44 px targets on touch screens. Each change is announced with the item’s name."
            bare
          >
            <StepperDemo />
          </Section>
        </div>

        <div className={styles.split}>
          <Section
            id="accordion"
            title="Accordion"
            lede="Product details in the order shoppers look for them. Plus opens a panel and minus closes it. Several panels can be open at once, and they work before the page’s scripts load."
            bare
          >
            <Accordion
              items={[
                {
                  id: 'sg-description',
                  title: 'Description',
                  defaultOpen: true,
                  content: (
                    <p>
                      A long, single-breasted coat in double-faced wool from Biella. The two faces are separated by hand at every
                      edge and turned in, so the coat has no lining at the front and falls straight when worn open.
                    </p>
                  ),
                },
                {
                  id: 'sg-fabric-care',
                  title: 'Fabric & care',
                  content: (
                    <>
                      <p>Outer: 100% virgin wool, double-faced, 620 g per metre. Sleeve lining: 100% cupro.</p>
                      <ul className={styles.careList}>
                        <li>
                          <CareSymbol symbol="dry-clean" label="Dry clean only" />
                        </li>
                        <li>
                          <CareSymbol symbol="do-not-wash" label="Do not wash" />
                        </li>
                        <li>
                          <CareSymbol symbol="iron-low" label="Iron on low heat with a pressing cloth" />
                        </li>
                      </ul>
                    </>
                  ),
                },
                {
                  id: 'sg-size-fit',
                  title: 'Size & fit',
                  content: (
                    <p>
                      Relaxed through the body, with room for a jumper underneath. Most customers take their usual size. The model is
                      5 ft 10 in (177 cm) and wears size S.
                    </p>
                  ),
                },
                {
                  id: 'sg-delivery-returns',
                  title: 'Delivery & returns',
                  content: <p>Free delivery across India. Free returns within 30 days, with doorstep pickup.</p>,
                },
                {
                  id: 'sg-details',
                  title: 'Product details',
                  content: (
                    <p>
                      Country of origin: Portugal. Marketed by {contact.legalName}, {contact.registeredOffice}. MRP ₹68,500, inclusive of all
                      taxes. Net quantity: 1 coat.
                    </p>
                  ),
                },
              ]}
            />
          </Section>

          <Section
            id="breadcrumbs-messages"
            title="Breadcrumbs and messages"
            lede="Breadcrumbs use a slash and mark the current page. Messages sit inline, next to what they refer to, and each carries an icon as well as a colour."
            bare
          >
            <div className={styles.stackWide}>
              {/* One breadcrumb per page: a second would repeat the "Breadcrumb" landmark. */}
              <Demo caption="On a collection page. The current page is not a link.">
                <Breadcrumbs items={[{ label: 'Women', href: '#breadcrumbs-messages' }, { label: 'Coats & jackets' }]} />
              </Demo>
              <Notice tone="success">Thank you. We will email you when the Oxford Shirt is back in stock in size 3XL.</Notice>
              <Notice tone="info">
                Express delivery is not available to PIN code 403001. Standard delivery arrives Thursday 29 October.
              </Notice>
              <Notice tone="error" title="Your payment did not go through.">
                No money has been taken. Please try again, or choose another payment method.
              </Notice>
            </div>
          </Section>
        </div>

        <div className={styles.split}>
          <Section
            id="toast"
            title="Toast"
            lede="For confirmations where there is no room for an inline message, such as moving an item from the wishlist to the bag. It stays for six seconds, waits while the pointer or focus is on it, and screen readers announce it."
            bare
          >
            <ToastCard
              className={styles.toastStill}
              message="Added to your bag"
              detail="The Oxford Shirt, Sky, size M (40)"
              image={{ src: '/images/products/the-oxford-shirt/sky-front.jpg' }}
              action={{ label: 'View bag', href: '#drawers' }}
            />
            <ToastDemo />
          </Section>
          <Section
            id="drawers"
            title="Drawers"
            lede="The bag, sign-in and size guide open in a drawer from the right; on phones the filters rise as a sheet. The drawer slides in, then the green thread runs along its top edge. Esc, the close button or a press on the shaded page closes it, and focus returns to the button that opened it."
            bare
          >
            <DrawerDemo />
          </Section>
        </div>

        <div className={styles.split}>
          <Section
            id="tape-measure"
            title="The tape measure"
            lede="A real scale with real numbers. It shows progress through a collection, never a loading spinner or a decorative divider."
            bare
          >
            <TapeDemo />
          </Section>
          <Section
            id="care"
            title="Care symbols"
            lede="ISO 3758 symbols, drawn, each with its instruction written beside it. Used once, in the product page’s Fabric & care section."
            bare
          >
            <ul className={styles.careGrid}>
              <li>
                <CareSymbol symbol="dry-clean" label="Dry clean only" />
              </li>
              <li>
                <CareSymbol symbol="do-not-wash" label="Do not wash" />
              </li>
              <li>
                <CareSymbol symbol="hand-wash" label="Hand wash cold" />
              </li>
              <li>
                <CareSymbol symbol="do-not-bleach" label="Do not bleach" />
              </li>
              <li>
                <CareSymbol symbol="iron-low" label="Iron on low heat" />
              </li>
              <li>
                <CareSymbol symbol="iron-medium" label="Iron on medium heat" />
              </li>
              <li>
                <CareSymbol symbol="do-not-tumble" label="Do not tumble dry" />
              </li>
            </ul>
          </Section>
        </div>

        <div className={styles.split}>
          <Section
            id="chalk"
            title="Tailor’s chalk"
            lede="The one hand-made mark: a running stitch, madras green on light grounds and sprig on dark ones. One per screen at most, in editorial moments only; never on product, bag or checkout pages."
            bare
          >
            <div className={styles.chalkRow}>
              <p className={styles.chalkLine}>
                Coats for winter and <ChalkUnderline>travel</ChalkUnderline>
              </p>
              <div className={`${styles.chalkInverse} inverse`}>
                <p className={styles.chalkLine}>
                  Finished <ChalkUnderline>by hand</ChalkUnderline>
                </p>
              </div>
            </div>
          </Section>
          <Section
            id="loading"
            title="Loading"
            lede="Quiet chambray blocks in the shape of what is still on its way: a card, its name and price, a paragraph. Never a spinner over the whole page, and no shimmer when reduced motion is set."
            bare
          >
            <div className={styles.skeletonRow} aria-busy="true">
              <div className={styles.skeletonCard}>
                <Skeleton className={styles.skeletonImage} />
                <Skeleton width="70%" height={18} />
                <Skeleton width="50%" height={14} />
                <Skeleton width={72} height={14} />
              </div>
              <div className={styles.skeletonCard}>
                <Skeleton className={styles.skeletonImage} />
                <Skeleton width="60%" height={18} />
                <Skeleton width="45%" height={14} />
                <Skeleton width={72} height={14} />
              </div>
              <div className={styles.skeletonText}>
                <Skeleton lines={4} />
              </div>
            </div>
          </Section>
        </div>

        <Section
          id="empty-state"
          title="Pattern paper and empty states"
          lede="Text always sits on poplin. Marker paper is used only for the drawing beside it."
        >
          <div className={styles.empty}>
            <PatternPaper className={styles.emptyArt}>
              <svg width="96" height="120" viewBox="0 0 96 120" aria-hidden="true" className={styles.emptyDrawing}>
                <path d="M20 30h56v76H20Z" className={styles.drawingFill} />
                <circle cx="48" cy="40" r="4" />
                <path d="M48 36C44 22 34 14 26 12" className={styles.drawingThread} />
                <path d="M48 92c-11-8-15-13.5-15-19 0-4.3 3.2-7.3 7-7.3 3.3 0 6 1.8 8 4.7 2-2.9 4.7-4.7 8-4.7 3.8 0 7 3 7 7.3 0 5.5-4 11-15 19Z" />
              </svg>
            </PatternPaper>
            <div className={styles.emptyText}>
              <h3 className={styles.emptyTitle}>Your wishlist is empty</h3>
              <p className={styles.secP}>Items you add to your wishlist are kept here. Sign in to see them on any device.</p>
              <div className={styles.emptyActions}>
                <Button href="#empty-state">Shop new in</Button>
                <Button variant="text" size="lg" href="#empty-state">
                  Sign in
                </Button>
              </div>
            </div>
          </div>
        </Section>

        <Section
          id="icons"
          title="Icons"
          lede="1.3 px strokes on a 20 px grid, with square ends. On desktop an icon always sits beside a word; on phones an icon-only button has a spoken name."
        >
          <ul className={styles.iconGrid}>
            {iconNames.map((name) => (
              <li key={name} className={styles.iconCell}>
                <Icon name={name} size={22} />
                <span>{iconMeaning[name]}</span>
                <code className={styles.iconKey}>{name}</code>
              </li>
            ))}
          </ul>
        </Section>
      </main>
      <ToastRegion />
    </>
  )
}

/** What each icon stands for in the shop, shown under the drawing. */
const iconMeaning: Record<IconName, string> = {
  search: 'Search',
  account: 'Account',
  heart: 'Wishlist',
  'heart-filled': 'In your wishlist',
  bag: 'Bag',
  close: 'Close',
  'chevron-down': 'Open a menu',
  'chevron-right': 'Next',
  'chevron-left': 'Previous',
  'arrow-right': 'Continue',
  check: 'Done',
  'check-circle': 'Confirmed',
  lock: 'Secure checkout',
  menu: 'Menu',
  plus: 'Increase',
  minus: 'Decrease',
  truck: 'Delivery',
  return: 'Returns',
  ruler: 'Size guide',
  scissors: 'Alterations',
  whatsapp: 'WhatsApp',
  phone: 'Call us',
  'map-pin': 'Visit the atelier',
  info: 'Information',
  alert: 'Error',
  filter: 'Filter',
  qr: 'Scan to pay',
  card: 'Card',
  bank: 'Net banking',
  upi: 'UPI',
  clock: 'Opening hours',
  gift: 'Gift wrap',
  parcel: 'Parcel',
  calendar: 'Fitting',
  needle: 'Repairs',
  share: 'Share',
  star: 'Rating',
  expand: 'Enlarge',
  mobile: 'Mobile number',
}

function Section({
  id,
  title,
  lede,
  children,
  bare = false,
}: {
  id: string
  title: string
  lede: string
  children: ReactNode
  /** Inside a two-column split, the split carries the rule and margins. */
  bare?: boolean
}) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={bare ? styles.sectionBare : styles.section}>
      <div>
        <h2 id={`${id}-h`} className={styles.secH}>
          {title}
        </h2>
        <p className={styles.secP}>{lede}</p>
      </div>
      {children}
    </section>
  )
}

function Demo({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div className={styles.demo}>
      {children}
      <span className={styles.cap}>{caption}</span>
    </div>
  )
}

function Spec({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className={styles.spec}>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  )
}
