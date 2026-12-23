/**
 * The wave-one primitives, rendered to HTML on the server: labels, descriptions, states and
 * spoken text are wired as the component contract (src/ui/README.md) requires.
 */
import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { rupees } from '@/lib/money'
import { STARTING_LOW_STOCK } from '@/lib/product-display'
import { Accordion } from '@/ui/Accordion'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { Button } from '@/ui/Button'
import { CareSymbol } from '@/ui/CareSymbol'
import { Checkbox } from '@/ui/Checkbox'
import { Drawer } from '@/ui/Drawer'
import { Field } from '@/ui/Field'
import { Icon, iconNames } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { Price } from '@/ui/Price'
import { QuantityStepper } from '@/ui/QuantityStepper'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Select } from '@/ui/Select'
import { ShopChoicesProvider } from '@/ui/ShopChoices'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import { Switch } from '@/ui/Switch'
import { TapeMeasure } from '@/ui/TapeMeasure'
import { Textarea } from '@/ui/Textarea'
import { TextInput, type TextInputProps } from '@/ui/TextInput'
import { ToastCard } from '@/ui/Toast'
import { WovenLabel } from '@/ui/WovenLabel'

const html = (element: ReactElement) => renderToStaticMarkup(element)
/** Visible and hidden text with the tags removed and spaces collapsed. */
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
/** The value of one attribute on the first tag that carries it. */
const attr = (markup: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(markup)?.[1]

describe('Field with TextInput', () => {
  const field = (props: { error?: string; hint?: string; optional?: boolean }) =>
    html(h(Field, { id: 'pin', label: 'PIN code', ...props, children: (control) => h(TextInput, { ...control, inputMode: 'numeric' }) }))

  it('labels the control and links the error and hint, error first', () => {
    const markup = field({ error: 'Enter a 6-digit PIN code, for example 400050', hint: 'We use it to check delivery' })
    expect(markup).toContain('<label for="pin"')
    expect(markup).toContain('id="pin"')
    expect(markup).toContain('aria-describedby="pin-error pin-hint"')
    expect(markup).toContain('aria-invalid="true"')
    expect(markup).toMatch(/<p id="pin-error"[^>]*role="alert"/)
    expect(text(markup)).toContain('Enter a 6-digit PIN code, for example 400050')
  })

  it('leaves the control valid and undescribed when there is nothing to say', () => {
    const markup = field({})
    expect(markup).not.toContain('aria-invalid')
    expect(markup).not.toContain('aria-describedby')
    expect(markup).not.toContain('role="alert"')
  })

  it('marks an optional field in words after the label', () => {
    expect(text(field({ optional: true }))).toContain('PIN code (optional)')
  })

  it('announces a prefix such as +91 with the field', () => {
    const markup = html(
      h(Field, {
        id: 'mobile',
        label: 'Mobile number',
        hint: 'For delivery updates',
        children: (control) => h(TextInput, { ...control, prefix: '+91', type: 'tel' }),
      }),
    )
    expect(markup).toContain('id="mobile-prefix"')
    expect(markup).toContain('aria-describedby="mobile-prefix mobile-hint"')
    expect(text(markup)).toContain('+91')
  })

  it('passes the same wiring to a Select', () => {
    const markup = html(
      h(Field, {
        id: 'state',
        label: 'State',
        error: 'Choose your state',
        children: (control) => h(Select, { ...control, defaultValue: 'Maharashtra' }, h('option', null, 'Maharashtra')),
      }),
    )
    expect(markup).toMatch(/<select[^>]*id="state"[^>]*aria-describedby="state-error"[^>]*aria-invalid="true"/)
    expect(markup).toMatch(/<svg[^>]*aria-hidden="true"/)
  })
})

/** Longer than any limit below: 44 characters, 40 times over. */
const pasted = 'We have been making shirts for a long time. '.repeat(40)
/** The words as they are drawn: a figure's digits and its comma are elements of their own. */
const drawn = (markup: string) => markup.replace(/<[^>]+>/g, '')

describe('Textarea', () => {
  it('counts characters against the limit and links the counter', () => {
    const markup = html(h(Textarea, { id: 'note', maxLength: 200, defaultValue: 'Please leave the parcel with the guard at the gate.' }))
    expect(text(markup)).toContain('51 of 200 characters')
    expect(markup).toContain('aria-describedby="note-count"')
    expect(markup).toContain('aria-live="polite"')
    expect(markup).not.toContain('aria-invalid')
  })

  it('takes a text longer than its limit whole, and says how much of it is too much', () => {
    const markup = html(h(Field, { id: 'text', label: 'Text', hint: 'Shown on the page', children: (control) => h(Textarea, { ...control, maxLength: 1_500, value: pasted, onChange() {} }) }))
    expect(markup).not.toMatch(/maxlength/i)
    expect(markup).toContain(pasted.trim())
    expect(drawn(markup)).toContain('1,759 of 1,500 characters: 259 too many.')
    // Beside the field as any problem is, and read out with it.
    expect(markup).toContain('aria-describedby="text-hint text-count"')
    expect(markup).toContain('aria-invalid="true"')
    // Spaces round the words are not kept, so they are not counted.
    expect(text(html(h(Textarea, { id: 'text', maxLength: 5, defaultValue: ' linen\n' })))).toContain('5 of 5 characters')
  })

  it('shows no counter without a limit', () => {
    expect(html(h(Textarea, { id: 'comments' }))).not.toContain('characters')
  })
})

describe('TextInput with a limit', () => {
  const field = (props: TextInputProps) => html(h(Field, { id: 'title', label: 'Title', hint: 'Up to 60 characters', children: (control) => h(TextInput, { ...control, maxLength: 60, ...props }) }))

  it('takes words longer than the limit whole, and says how much of them is too much', () => {
    for (const props of [{ value: pasted, onChange() {} }, { defaultValue: pasted }]) {
      const markup = field(props)
      expect(markup).not.toMatch(/maxlength/i)
      expect(drawn(markup)).toContain('1,759 of 60 characters: 1,699 too many.')
      expect(markup).toContain('aria-describedby="title-hint title-count"')
      expect(markup).toContain('aria-invalid="true"')
    }
  })

  it('says nothing while the words are within it', () => {
    const markup = field({ defaultValue: 'Our story' })
    expect(markup).not.toMatch(/maxlength|aria-invalid/i)
    expect(markup).toContain('aria-describedby="title-hint"')
    expect(text(markup)).toBe('Title Up to 60 characters')
  })

  it('leaves a number, a code or an address to the limit of the browser', () => {
    for (const props of [{ inputMode: 'numeric' }, { type: 'tel' }, { type: 'email' }, { spellCheck: false }, { autoCapitalize: 'characters' }] satisfies TextInputProps[]) {
      const markup = field({ ...props, maxLength: 6, defaultValue: '1234567' })
      expect(markup).toContain('maxLength="6"')
      expect(drawn(markup)).not.toContain('too many')
    }
  })
})

describe('Price', () => {
  it('sets an amount in the shop font with Indian grouping', () => {
    const markup = html(h(Price, { amount: rupees(1_48_000) }))
    expect(markup).toMatch(/class="price /)
    expect(text(markup)).toBe('₹1,48,000')
  })

  it('reads a sale as "Sale price ₹47,950, was ₹68,500", the old price struck', () => {
    const markup = html(h(Price, { amount: rupees(47_950), was: rupees(68_500) }))
    expect(text(markup)).toBe('Sale price ₹47,950 , was ₹68,500')
    expect(markup).toContain('<span class="visually-hidden">Sale price </span>')
    expect(markup).toMatch(/was <s[^>]*>₹68,500<\/s>/)
  })

  it('ignores a was-price that is not higher', () => {
    const markup = html(h(Price, { amount: rupees(68_500), was: rupees(68_500) }))
    expect(text(markup)).toBe('₹68,500')
    expect(markup).not.toMatch(/<s[ >]/)
  })

  it('reads zero as Free', () => {
    expect(text(html(h(Price, { amount: 0 })))).toBe('Free')
  })

  it('gives the percentage off only where the owner shows it, in whole percents from 1%', () => {
    const inShop = (percentOff: boolean, amount: number, was: number) =>
      html(h(ShopChoicesProvider, { choices: { low: STARTING_LOW_STOCK, notify: true, guests: true, percentOff, sends: { sms: true, email: true } }, children: h(Price, { amount, was }) }))
    // 14.29%, never rounded up; read after a pause, as the was price is.
    expect(inShop(true, rupees(899), rupees(1_049))).toContain('<span class="visually-hidden">,</span> <span class="_off_')
    expect(text(inShop(true, rupees(899), rupees(1_049)))).toBe('Sale price ₹899 , was ₹1,049 , 14% off')
    expect(text(inShop(false, rupees(899), rupees(1_049)))).not.toContain('%')
    expect(text(html(h(Price, { amount: rupees(899), was: rupees(1_049) })))).not.toContain('%')
    // Less than 1%, and a price that is not reduced.
    expect(text(inShop(true, rupees(1_045), rupees(1_049)))).toBe('Sale price ₹1,045 , was ₹1,049')
    expect(text(inShop(true, rupees(1_049), rupees(1_049)))).toBe('₹1,049')
  })
})

describe('Button', () => {
  it('is a button that does not submit by default', () => {
    const markup = html(h(Button, { children: 'Add to bag' }))
    expect(markup).toMatch(/^<button type="button"/)
  })

  it('becomes a link when it navigates', () => {
    const markup = html(h(Button, { href: '/checkout', variant: 'primary', children: 'Go to checkout' }))
    expect(markup).toMatch(/^<a [^>]*href="\/checkout"/)
    expect(markup).not.toContain('type=')
  })

  it('keeps its label for width while loading, shows the loading label and cannot submit', () => {
    const markup = html(h(Button, { type: 'submit', loading: true, loadingLabel: 'Adding…', children: 'Add to bag' }))
    expect(markup).toContain('type="button"')
    expect(markup).toContain('aria-disabled="true"')
    expect(text(markup)).toContain('Adding…')
    expect(text(markup)).toContain('Add to bag')
  })

  it('passes pressed state through for wishlist toggles', () => {
    const markup = html(h(Button, { variant: 'secondary', 'aria-pressed': true, children: 'In your wishlist' }))
    expect(markup).toContain('aria-pressed="true"')
  })
})

describe('Choices', () => {
  it('Checkbox links its hint and is never ticked unless asked', () => {
    const markup = html(h(Checkbox, { id: 'letters', label: 'Join our newsletter', hint: 'You can unsubscribe at any time.' }))
    expect(markup).toContain('type="checkbox"')
    expect(markup).toContain('aria-describedby="letters-hint"')
    expect(markup).toContain('<label for="letters"')
    expect(markup).not.toContain('checked')
  })

  it('RadioCard reads its title with its price, and gives the reason when it cannot be chosen', () => {
    const markup = html(
      h(RadioCardGroup, {
        legend: 'Payment method',
        children: h(RadioCard, {
          id: 'cod',
          name: 'payment',
          value: 'cod',
          title: 'Cash on delivery',
          description: 'Pay when it arrives',
          aside: 'Free',
          disabled: true,
          disabledReason: 'Not available on orders above ₹3,000',
        }),
      }),
    )
    expect(markup).toContain('<fieldset')
    expect(markup).toContain('<legend')
    expect(markup).toContain('aria-labelledby="cod-title cod-aside"')
    expect(markup).toContain('aria-describedby="cod-note"')
    expect(markup).toContain('disabled=""')
    expect(text(markup)).toContain('Not available on orders above ₹3,000')
    expect(text(markup)).not.toContain('Pay when it arrives')
  })

  it('RadioCardGroup announces an error', () => {
    const markup = html(h(RadioCardGroup, { legend: 'Pickup date', error: 'Choose a pickup date', children: null }))
    expect(markup).toMatch(/role="alert"[^>]*>.*Choose a pickup date/)
  })

  it('Switch is a named switch with its state', () => {
    const markup = html(h(Switch, { id: 'sale', checked: true, onChange: () => undefined, label: 'Sale only', description: 'Items with a reduced price' }))
    expect(markup).toContain('role="switch"')
    expect(markup).toContain('aria-checked="true"')
    expect(markup).toContain('aria-labelledby="sale-label"')
    expect(markup).toContain('aria-describedby="sale-description"')
  })
})

describe('QuantityStepper', () => {
  it('names both buttons after the item and keeps a limit focusable but inactive', () => {
    const markup = html(h(QuantityStepper, { value: 1, max: 3, onChange: () => undefined, label: 'Quantity of the Oxford Shirt' }))
    expect(markup).toContain('role="group"')
    expect(markup).toContain('aria-label="Quantity of the Oxford Shirt"')
    expect(markup).toMatch(/aria-label="Decrease quantity of the Oxford Shirt" aria-disabled="true"/)
    expect(markup).toMatch(/aria-label="Increase quantity of the Oxford Shirt"(?! aria-disabled)/)
    expect(markup).toContain('aria-live="polite"')
    expect(text(markup)).toContain('Quantity of the Oxford Shirt: 1')
  })

  it('stops at the stock limit', () => {
    const markup = html(h(QuantityStepper, { value: 2, max: 2, onChange: () => undefined, label: 'Quantity of the Poplin Shirt' }))
    expect(markup).toMatch(/aria-label="Increase quantity of the Poplin Shirt" aria-disabled="true"/)
  })
})

describe('Navigation and disclosure', () => {
  it('Breadcrumbs mark the last item as the current page, without a link', () => {
    const markup = html(h(Breadcrumbs, { items: [{ label: 'Home', href: '/' }, { label: 'Oxford shirts', href: '/men/oxford-shirts' }] }))
    expect(markup).toContain('aria-label="Breadcrumb"')
    expect(markup).toContain('href="/"')
    expect(markup).not.toContain('href="/men/oxford-shirts"')
    expect(markup).toMatch(/aria-current="page"[^>]*>Oxford shirts/)
  })

  it('Accordion works without scripts and opens the first section when asked', () => {
    const markup = html(
      h(Accordion, {
        items: [
          { id: 'description', title: 'Description', content: 'A button-down in Oxford cotton.', defaultOpen: true },
          { id: 'fabric-care', title: 'Fabric & care', content: 'Dry clean only.' },
        ],
      }),
    )
    expect(markup).toMatch(/<details id="description"[^>]*open=""/)
    expect(markup).toMatch(/<details id="fabric-care"(?![^>]*open)/)
    expect(markup.match(/<summary/g)).toHaveLength(2)
  })

  it('Drawer renders a closed, named modal dialog', () => {
    const markup = html(h(Drawer, { open: false, onClose: () => undefined, title: 'Your bag (2)', children: 'Order summary' }))
    expect(markup).toMatch(/^<dialog/)
    expect(markup).not.toMatch(/<dialog[^>]* open/)
    const labelledBy = attr(markup, 'aria-labelledby')
    expect(labelledBy).toBeTruthy()
    expect(markup).toContain(`<h2 id="${labelledBy}"`)
    expect(markup).toContain('aria-label="Close"')
  })
})

describe('Signals and finishing', () => {
  it('Icon is decorative unless it has a spoken name', () => {
    expect(html(h(Icon, { name: 'bag' }))).toContain('aria-hidden="true"')
    const named = html(h(Icon, { name: 'bag', title: 'Bag' }))
    expect(named).toContain('role="img"')
    expect(named).toContain('aria-label="Bag"')
    expect(named).toContain('stroke-width="1.3"')
  })

  it('Icon includes every name in the contract', () => {
    const contract = [
      'search', 'account', 'heart', 'heart-filled', 'bag', 'close', 'chevron-down', 'chevron-right', 'chevron-left',
      'arrow-right', 'check', 'check-circle', 'lock', 'menu', 'plus', 'minus', 'truck', 'return', 'ruler', 'scissors',
      'whatsapp', 'phone', 'map-pin', 'info', 'alert', 'filter', 'qr', 'card', 'bank', 'upi', 'clock', 'gift',
    ]
    for (const name of contract) expect(iconNames).toContain(name)
  })

  it('Notice speaks politely for success and at once for an error, always with an icon', () => {
    expect(html(h(Notice, { tone: 'success', children: 'Thank you.' }))).toMatch(/^<div role="status"/)
    expect(html(h(Notice, { tone: 'error', title: 'Your payment was unsuccessful.', children: 'You have not been charged.' }))).toMatch(
      /^<div role="alert"/,
    )
    const info = html(h(Notice, { tone: 'info', children: 'Express delivery is not available.' }))
    expect(info).not.toContain('role=')
    expect(info).toContain('<svg')
  })

  it('CareSymbol always writes the instruction beside the drawing', () => {
    const markup = html(h(CareSymbol, { symbol: 'dry-clean', label: 'Dry clean only' }))
    expect(text(markup)).toBe('Dry clean only')
    expect(markup).toContain('aria-hidden="true"')
  })

  it('TapeMeasure reports progress and clamps impossible counts', () => {
    const markup = html(h(TapeMeasure, { shown: 6, total: 18, label: 'Showing 6 of 18 items' }))
    expect(markup).toContain('role="progressbar"')
    expect(markup).toContain('aria-valuenow="6"')
    expect(markup).toContain('aria-valuemax="18"')
    expect(markup).toContain('aria-valuetext="6 of 18"')
    // A tick every 10 %, from 0 to the full length.
    expect(markup.match(/<span aria-hidden="true"[^>]*style="(?:left|right):/g)).toHaveLength(11)
    const over = html(h(TapeMeasure, { shown: 30, total: 18, label: 'Showing 18 of 18 items' }))
    expect(over).toContain('aria-valuenow="18"')
    const empty = html(h(TapeMeasure, { shown: 0, total: 0, label: 'No items' }))
    expect(empty).toContain('aria-valuenow="0"')
    expect(empty).toContain('width:0%')
  })

  it('Selvedge and Skeleton are hidden from assistive technology', () => {
    expect(html(h(Selvedge, {}))).toContain('aria-hidden="true"')
    const lines = html(h(Skeleton, { lines: 3 }))
    expect(lines).toMatch(/^<span aria-hidden="true"/)
    expect(lines.match(/<span[^>]*style="height:12px/g)).toHaveLength(3)
  })

  it('WovenLabel keeps the words as written; capitals come from the style', () => {
    expect(text(html(h(WovenLabel, { children: 'Made in India' })))).toBe('Made in India')
  })

  it('ToastCard shows the message, the item and the action', () => {
    const markup = html(
      h(ToastCard, { message: 'Added to your bag', detail: 'The Oxford Shirt, Sky, size S (38)', action: { label: 'View bag', href: '/bag' } }),
    )
    expect(text(markup)).toBe('Added to your bag The Oxford Shirt, Sky, size S (38) View bag')
    expect(markup).toContain('href="/bag"')
  })
})
