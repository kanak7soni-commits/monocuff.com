import { expect, test } from '@playwright/test'
import { deliveredOrder, look, newCustomer } from './customers'
import { closeDb } from './helpers'
import { db, main, openOffice, putBack, save } from './office'

/*
 * The owner's choices about returns, changed in the office and followed in the shop, at 1440 px and
 * 390 px. Each test puts back what it changed; afterAll does it again for one that stopped half way.
 */

const SCREENS = { 'settings.contact': '/admin/settings/contact', 'settings.policies': '/admin/settings/policies' }
const OXFORD = { slug: 'the-oxford-shirt', colour: 'White', size: 'L' }

test.afterAll(async ({ browser }) => {
  await putBack(browser, SCREENS)
  await db.end()
  await closeDb()
})

test('parcels and returns go to their own address, and the registered office stays on the terms', async ({ page, browser }) => {
  const order = await deliveredOrder(await newCustomer({ guest: true }), [OXFORD])
  await openOffice(page, SCREENS['settings.contact'])
  const office = await main(page).getByLabel('Registered office').inputValue()
  const address = main(page).getByLabel('Address for parcels and returns')
  await address.fill('Gala 6, Rahul Industrial Estate, Bhiwandi, Maharashtra')
  await main(page).getByLabel('Telephone at this address').fill('98200 11223')
  // Without its PIN code a courier could not bring a parcel back.
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(main(page).getByText('Include the PIN code, so that parcels can be returned to you.')).toBeVisible()
  await address.fill('Gala 6, Rahul Industrial Estate, Bhiwandi, Maharashtra 421302')
  await save(page, 'Contact and legal details')
  await look(page, 'Contact and legal')

  // The label of an order placed before the change: the name customers know first, then the new address.
  await openOffice(page, `/admin/orders/labels?orders=${order.number}`)
  const label = page.getByRole('article', { name: `Address label for order ${order.number}` })
  await expect(label).toContainText(/If undelivered, return to\s*Stitchford\s*Stitchford Clothing Private Limited, Gala 6, Rahul Industrial Estate/)
  await expect(label).toContainText('421302. Telephone +91 98200 11223.')

  const shopper = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shopper.goto('/help/returns')
  await expect(main(shopper).getByText(/Gala 6, Rahul Industrial Estate, Bhiwandi, Maharashtra 421302 \(telephone \+91 98200 11223\)/)).toBeVisible()
  await look(shopper, 'Returns & exchanges with an address for parcels')
  await shopper.goto('/legal/terms')
  await expect(main(shopper).getByText(`with its registered office at ${office}`)).toBeVisible()
  await expect(main(shopper).getByText(/by tracked courier to Stitchford Clothing Private Limited, Gala 6/)).toBeVisible()
  await expect(shopper.getByRole('contentinfo')).toContainText(office)
  await shopper.close()

  await putBack(browser, { 'settings.contact': SCREENS['settings.contact'] })
})
