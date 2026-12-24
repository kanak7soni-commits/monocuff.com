import { expect, test, type Page } from './base'
import { confirm, deliveredOrder, dialog, inStock, look, newCustomer, signInCustomer, type Customer } from './customers'
import { latestMessage, restorePolicies, setPolicies } from './helpers'
import { main, openOffice } from './office'

/*
 * The whole life of an exchange as the customer follows it: asked for in the account, then each step of the office
 * with what the order's page says of it and the message sent. The new size handed over at the pickup, and sent on
 * its own beside a refund (Settings, Policies, Delivery of the new size).
 */

const OXFORD = { slug: 'the-oxford-shirt', colour: 'White', size: 'L' }
const POPLIN = { slug: 'the-poplin-shirt', colour: 'Light blue', size: 'L' }

test.beforeEach(async () => {
  await inStock(OXFORD.slug, OXFORD.colour, 'M')
})
test.afterAll(async ({ browser }) => {
  await restorePolicies(browser)
})

/** Fills in the request of a customer: each item too big, for the size below it or for a refund. Answers the return's number and the day of the pickup. */
async function request(theirs: Page, items: { name: string; exchange?: boolean }[]): Promise<{ number: string; day: string }> {
  const form = main(theirs)
  for (const [i, { name, exchange }] of items.entries()) {
    const chosen = form.getByRole('checkbox', { name })
    await expect(async () => {
      if (!(await chosen.isChecked())) await chosen.press('Space')
      await form.getByRole('combobox', { name: 'Reason for return' }).nth(i).selectOption('Too big', { timeout: 1000 })
      await expect(form.getByRole('radio', { name: /^Refund/ }).nth(i)).toBeChecked({ timeout: 1000 })
    }).toPass({ timeout: 30_000 })
    if (exchange) {
      await form.getByRole('radio', { name: /^Exchange for another size/ }).nth(i).press('Space')
      await expect(form.getByRole('combobox', { name: 'New size' })).toHaveValue('M')
    }
  }
  const day = (await form.getByRole('group', { name: 'Pickup date' }).getByRole('radio').first().evaluate((radio) => (radio as HTMLInputElement).labels?.[0]?.textContent ?? '')).split(/\d+\sam/)[0]!.trim()
  await look(theirs, 'the request of an exchange')
  await form.getByRole('button', { name: 'Request pickup' }).click()
  const booked = form.getByRole('status').filter({ hasText: 'Your pickup is booked' })
  await expect(booked).toBeFocused()
  return { number: (await booked.innerText()).match(/RT-\d{4}/)![0], day }
}

/** What the order's page says of the return now, under this heading; and the message sent of the step. */
async function told(theirs: Page, customer: Customer, order: string, heading: string, says: (string | RegExp)[], message: { template: string; says: string }) {
  await theirs.goto(`/account/orders/${order}`)
  const card = main(theirs).getByRole('region', { name: heading })
  for (const words of says) await expect(card).toContainText(words)
  expect((await latestMessage(customer.email, message.template)).body).toContain(message.says)
}

test('a new size handed over at the pickup: asked for online, complete once the courier has come', async ({ page, browser }) => {
  const customer = await newCustomer()
  const order = await deliveredOrder(customer, [OXFORD])
  const theirs = await signInCustomer(browser, customer, `/account/orders/${order.number}/return`)
  const { number, day } = await request(theirs, [{ name: 'The Oxford Shirt', exchange: true }])
  await expect(main(theirs)).toContainText('The courier will deliver size M (40) when collecting the Oxford Shirt, free of charge.')
  await told(theirs, customer, order.number, 'Your exchange is booked', [`The courier will collect the Oxford Shirt on ${day}, between 10 am and 6 pm, and deliver size M at the same time. Exchanges are free.`], {
    template: 'return-scheduled',
    says: `Your Stitchford exchange ${number} is booked. The courier will collect the Oxford Shirt in White, size L, on ${day}, between 10 am and 6 pm, and deliver size M at the same time.`,
  })

  await openOffice(page, `/admin/returns/${number}`, 'manager')
  await confirm(await dialog(page, 'Mark as picked up', /picked up\?$/), `Mark return ${number} as picked up`)
  const complete = [/The courier collected the Oxford Shirt on \d+ \w+ and delivered size M\./]
  await told(theirs, customer, order.number, 'Your exchange is complete', complete, { template: 'return-picked-up', says: `Your Stitchford exchange ${number} is complete. We have collected your parcel and delivered size M.` })
  await look(theirs, 'an exchange handed over at the pickup')

  await confirm(await dialog(page, 'Mark as received', 'Receive return'), `Mark return ${number} as received`)
  await told(theirs, customer, order.number, 'Your exchange is complete', complete, { template: 'return-received', says: `We have received the parcel for your Stitchford exchange ${number}. No further action is needed.` })

  await main(page).getByRole('button', { name: 'Mark as exchanged' }).click()
  await expect(main(page).locator('header').first()).toContainText('Exchanged')
  await theirs.reload()
  await expect(main(theirs)).toContainText(`Return ${number}: exchange completed for the Oxford Shirt.`)
  await expect(main(theirs).getByRole('link', { name: 'Return or exchange' })).toHaveCount(0)
  await theirs.context().close()
})

test('a new size sent on its own beside a refund: each step says what has been done and what is to come', async ({ page, browser }) => {
  await setPolicies(browser, {}, { 'Delivery of the new size': 'Sent afterwards' })
  const customer = await newCustomer()
  const order = await deliveredOrder(customer, [OXFORD, POPLIN])
  const theirs = await signInCustomer(browser, customer, `/account/orders/${order.number}/return`)
  const { number, day } = await request(theirs, [{ name: 'The Oxford Shirt', exchange: true }, { name: 'The Poplin Shirt' }])
  const refund = 'We check returns within 2 working days of receiving them, and will then refund ₹849 for the Poplin Shirt to your card ending 1111.'
  const toCome = 'We will dispatch the Oxford Shirt in size M and send you the tracking details.'
  await told(theirs, customer, order.number, 'Your pickup is booked', [`The courier will collect the Oxford Shirt and the Poplin Shirt on ${day}, between 10 am and 6 pm. ${refund} We will dispatch the Oxford Shirt in size M once the courier has collected your parcel.`], {
    template: 'return-scheduled',
    says: 'We will dispatch size M once the courier has collected your parcel. We will check the items within 2 working days of receiving them, and then issue your refund.',
  })

  await openOffice(page, `/admin/returns/${number}`, 'manager')
  await confirm(await dialog(page, 'Mark as picked up', /picked up\?$/), `Mark return ${number} as picked up`)
  await told(theirs, customer, order.number, 'Your return is on its way to us', [`${refund} ${toCome}`], { template: 'return-picked-up', says: 'We will dispatch size M and send you the tracking details.' })
  await confirm(await dialog(page, 'Mark as received', 'Receive return'), `Mark return ${number} as received`)
  await told(theirs, customer, order.number, 'We have received your return', [`We are checking the Poplin Shirt and will issue your refund of ₹849 to your card ending 1111 within 2 working days of receiving it. ${toCome}`], {
    template: 'return-received',
    says: 'We will dispatch size M and send you the tracking details.',
  })

  const send = await dialog(page, 'Send the new size', 'Send the new size')
  await send.getByLabel('AWB').fill('77310008888')
  await confirm(send, 'Mark the new size as sent')
  const dispatched = /We dispatched the Oxford Shirt in size M on \d+ \w+ with Delhivery, AWB 77310008888\./
  await told(theirs, customer, order.number, 'We have received your return', [dispatched], { template: 'return-new-size-sent', says: `We have dispatched size M for your Stitchford return ${number} with Delhivery (AWB 77310008888).` })
  await confirm(await dialog(page, /^Refund ₹849/, 'Refund return'), `Refund return ${number}`)
  await told(theirs, customer, order.number, 'Your refund has been issued', [/We have refunded ₹849 for the Poplin Shirt\. It will reach your card ending 1111 by \d+ \w+\./, dispatched], {
    template: 'return-refunded',
    says: `We have refunded ₹849 for your Stitchford return ${number} (order ${order.number}) to your card ending 1111.`,
  })
  await look(theirs, 'an exchange beside a refund, both done')
  await theirs.context().close()
})
