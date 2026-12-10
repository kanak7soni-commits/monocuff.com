'use client'

import Image from 'next/image'
import { useState } from 'react'
import { rupees } from '@/lib/money'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Drawer } from '@/ui/Drawer'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { Price } from '@/ui/Price'
import { QuantityStepper } from '@/ui/QuantityStepper'
import { Radio, RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Switch } from '@/ui/Switch'
import { TapeMeasure } from '@/ui/TapeMeasure'
import { TextInput } from '@/ui/TextInput'
import { useToast } from '@/ui/Toast'
import styles from './styleguide.module.css'

export function DeliveryChoiceDemo() {
  const [method, setMethod] = useState('standard')
  return (
    <RadioCardGroup legend="Delivery method" hint="Express delivery is available in Mumbai, Delhi NCR and Bengaluru.">
      <RadioCard
        name="sg-delivery"
        value="standard"
        checked={method === 'standard'}
        onChange={(event) => setMethod(event.target.value)}
        title="Standard delivery"
        description="Arrives Thursday 29 October"
        aside="Free"
      />
      <RadioCard
        name="sg-delivery"
        value="express"
        checked={method === 'express'}
        onChange={(event) => setMethod(event.target.value)}
        title="Express delivery"
        description="Arrives tomorrow, Monday 26 October, when you order by 1 pm"
        aside={<Price amount={rupees(750)} />}
      />
    </RadioCardGroup>
  )
}

export function PaymentMethodDemo() {
  const [method, setMethod] = useState('upi')
  const choose = (event: { target: { value: string } }) => setMethod(event.target.value)
  return (
    <RadioCardGroup legend="Payment method">
      <RadioCard
        name="sg-payment"
        value="upi"
        checked={method === 'upi'}
        onChange={choose}
        title="UPI"
        description="Pay with any UPI app such as Google Pay, PhonePe or Paytm"
      >
        <Field id="sg-upi" label="UPI ID" hint="You will approve the payment in your UPI app.">
          {(field) => (
            <div className={styles.inline}>
              <TextInput {...field} autoComplete="off" defaultValue="ananyarao@okicici" />
              <Button variant="secondary" className={styles.inlineButton}>
                Verify
              </Button>
            </div>
          )}
        </Field>
      </RadioCard>
      <RadioCard
        name="sg-payment"
        value="card"
        checked={method === 'card'}
        onChange={choose}
        title="Credit or debit card"
        description="RuPay, Visa, Mastercard and American Express"
      />
      <RadioCard
        name="sg-payment"
        value="netbanking"
        checked={method === 'netbanking'}
        onChange={choose}
        title="Net banking"
        description="HDFC Bank, ICICI Bank, SBI, Axis Bank, Kotak and all other major banks"
      />
      <RadioCard
        name="sg-payment"
        value="emi"
        checked={method === 'emi'}
        onChange={choose}
        title="EMI"
        description="No-cost EMI from ₹14,717 a month on select credit cards"
      />
      <RadioCard
        name="sg-payment"
        value="cod"
        checked={method === 'cod'}
        onChange={choose}
        title="Cash on delivery"
        disabled
        disabledReason="Not available on orders above ₹50,000"
      />
    </RadioCardGroup>
  )
}

export function SwitchDemo() {
  const [saleOnly, setSaleOnly] = useState(false)
  const [expressOnly, setExpressOnly] = useState(true)
  return (
    <div className={styles.stack}>
      <Switch checked={saleOnly} onChange={setSaleOnly} label="Sale only" />
      <Switch
        checked={expressOnly}
        onChange={setExpressOnly}
        label="Express delivery only"
        description="Items that can arrive tomorrow in Mumbai, Delhi NCR and Bengaluru"
      />
      <Switch checked={false} onChange={() => undefined} label="Gift wrap" description="Not available for gift cards" disabled />
    </div>
  )
}

/** The bag's limit per line (MAX_PER_LINE in src/server/cart.ts), or the stock when that is lower. */
const PER_LINE = 5

export function StepperDemo() {
  const [oxford, setOxford] = useState(1)
  const [linen, setLinen] = useState(2)
  return (
    <div className={styles.stepperRow}>
      <div className={styles.demo}>
        <QuantityStepper value={oxford} max={PER_LINE} onChange={setOxford} label="Quantity of the Oxford Shirt" />
        <span className={styles.cap}>At the lowest quantity the minus is muted but stays in the tab order.</span>
      </div>
      <div className={styles.demo}>
        <QuantityStepper value={linen} max={2} onChange={setLinen} label="Quantity of the Linen Shirt" />
        <span className={styles.cap}>Only 2 left in Ink, size S, so the plus stops at 2.</span>
      </div>
      <div className={styles.demo}>
        <QuantityStepper value={1} max={4} onChange={() => undefined} label="Quantity of the Driving Gloves" disabled />
        <span className={styles.cap}>Disabled while the bag updates.</span>
      </div>
    </div>
  )
}

export function ToastDemo() {
  const { toast } = useToast()
  const [adding, setAdding] = useState(false)

  function addToBag() {
    setAdding(true)
    window.setTimeout(() => {
      setAdding(false)
      toast({
        message: 'Added to your bag',
        detail: 'The Oxford Shirt, Sky, size M (40)',
        image: { src: '/images/products/the-oxford-shirt/sky-front.jpg' },
        action: { label: 'View bag', href: '#drawers' },
      })
    }, 900)
  }

  return (
    <div className={styles.buttonRow}>
      <Button onClick={addToBag} loading={adding} loadingLabel="Adding…" className={styles.fixedButton}>
        Add to bag
      </Button>
      <Button
        variant="secondary"
        onClick={() => toast({ message: 'Moved to your wishlist', detail: 'The Linen Shirt, Sand, size L (42)', tone: 'info' })}
      >
        Move to wishlist
      </Button>
    </div>
  )
}

export function DrawerDemo() {
  const [bagOpen, setBagOpen] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [quantities, setQuantities] = useState({ oxford: 1, linen: 1 })
  const [sort, setSort] = useState('recommended')
  const [saleOnly, setSaleOnly] = useState(false)

  return (
    <div className={styles.buttonRow}>
      <Button variant="secondary" icon={<Icon name="bag" size={18} />} onClick={() => setBagOpen(true)}>
        Bag (2)
      </Button>
      <Button variant="secondary" icon={<Icon name="filter" size={18} />} onClick={() => setFilterOpen(true)}>
        Filter and sort (1)
      </Button>

      <Drawer
        open={bagOpen}
        onClose={() => setBagOpen(false)}
        title="Added to your bag"
        titleIcon={<Icon name="check-circle" size={22} className={styles.loden} />}
        width={500}
        footer={
          <>
            <Button size="lg" fullWidth icon={<Icon name="lock" size={16} />} href="#drawers">
              Go to checkout
            </Button>
            <Button variant="secondary" fullWidth href="#drawers">
              Pay with UPI
            </Button>
            <p className={styles.policy}>
              <Icon name="return" size={16} />
              Free returns within 30 days, with doorstep pickup
            </p>
          </>
        }
      >
        <section aria-labelledby="sg-summary" className={styles.summary}>
          <div className={styles.summaryHead}>
            <h3 id="sg-summary">Order summary</h3>
            <span>{quantities.oxford + quantities.linen} items</span>
          </div>
          <BagLineDemo
            image="/images/products/the-oxford-shirt/sky-front.jpg"
            name="The Oxford Shirt"
            fabric="in Oxford cotton"
            variant="Sky, size M (40)"
            amount={rupees(999)}
            quantity={quantities.oxford}
            max={PER_LINE}
            onQuantity={(oxford) => setQuantities((q) => ({ ...q, oxford }))}
          />
          <BagLineDemo
            image="/images/products/the-linen-shirt/sand-front.jpg"
            name="The Linen Shirt"
            fabric="in cotton-linen"
            variant="Sand, size L (42)"
            amount={rupees(1_199)}
            quantity={quantities.linen}
            max={PER_LINE}
            onQuantity={(linen) => setQuantities((q) => ({ ...q, linen }))}
          />
          <dl className={styles.totals}>
            <div>
              <dt>Subtotal</dt>
              <dd>
                <Price amount={rupees(999) * quantities.oxford + rupees(1_199) * quantities.linen} size="sm" />
              </dd>
            </div>
            <div className={styles.muted}>
              <dt>Delivery, arrives Thursday 29 October</dt>
              <dd>Free</dd>
            </div>
          </dl>
        </section>
      </Drawer>

      <Drawer
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="Filter and sort"
        side="bottom"
        width={440}
        closeLabel="Close filters"
        footer={
          <div className={styles.footerPair}>
            <Button variant="secondary" onClick={() => setSaleOnly(false)}>
              Clear all
            </Button>
            <Button onClick={() => setFilterOpen(false)}>Show 18 items</Button>
          </div>
        }
      >
        <div className={styles.sheet}>
          <fieldset className={styles.stack}>
            <legend className={styles.legend}>Sort by</legend>
            {[
              ['recommended', 'Recommended'],
              ['new', 'New in'],
              ['price-asc', 'Price: low to high'],
              ['price-desc', 'Price: high to low'],
            ].map(([value, label]) => (
              <Radio
                key={value}
                name="sg-sort"
                value={value}
                label={label}
                checked={sort === value}
                onChange={(event) => setSort(event.target.value)}
              />
            ))}
          </fieldset>
          <fieldset className={styles.stack}>
            <legend className={styles.legend}>Colour</legend>
            <Checkbox label="Ink" defaultChecked />
            <Checkbox label="Loden" />
            <Checkbox label="Sand" />
          </fieldset>
          <Switch checked={saleOnly} onChange={setSaleOnly} label="Sale only" />
        </div>
      </Drawer>
    </div>
  )
}

function BagLineDemo(props: {
  image: string
  name: string
  fabric: string
  variant: string
  amount: number
  quantity: number
  max: number
  onQuantity: (value: number) => void
}) {
  return (
    <div className={styles.line}>
      <Image src={props.image} alt="" width={64} height={96} sizes="64px" className={styles.lineImage} />
      <div className={styles.lineText}>
        <span className={styles.lineName}>{props.name}</span>
        <span className={styles.lineFabric}>{props.fabric}</span>
        <span className={styles.lineMeta}>{props.variant}</span>
        <QuantityStepper
          value={props.quantity}
          max={props.max}
          onChange={props.onQuantity}
          label={`Quantity of ${props.name.replace(/^The /, 'the ')}`}
          className={styles.lineStepper}
        />
        <span className={styles.lineActions}>
          <Button variant="text">Move to wishlist</Button>
          <Button variant="text">Remove</Button>
        </span>
      </div>
      <Price amount={props.amount * props.quantity} />
    </div>
  )
}

export function TapeDemo() {
  const total = 18
  const [shown, setShown] = useState(6)
  const done = shown >= total
  return (
    <div className={styles.tapeDemo}>
      <TapeMeasure shown={shown} total={total} label={`Showing ${shown} of ${total} items`} />
      {done ? (
        <Notice tone="success">You have seen all 10 shirts.</Notice>
      ) : (
        <Button variant="secondary" onClick={() => setShown((value) => Math.min(total, value + 6))} className={styles.loadMore}>
          Load more
        </Button>
      )}
    </div>
  )
}
