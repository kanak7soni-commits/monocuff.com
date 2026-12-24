import { expect, test, type Page } from './base'
import { deliveredOrder, newCustomer } from './customers'
import { interactive } from './helpers'
import { db, main, openOffice, toast } from './office'

/*
 * Going on while something is still being saved, on a slow connection: a link opens at once, as it does with nothing
 * under way (src/ui/leaving.ts), what was sent is done all the same, and a refusal finds whoever made the step on the
 * page they have gone on to (src/ui/admin/useLateRefusal).
 */

test.afterAll(async () => {
  await db.end()
})

const heading = (page: Page, name: string | RegExp) => main(page).getByRole('heading', { level: 1, name })

/** The next form sent from this page arrives; its answer is held back until the function returned is called. */
async function holdNextAnswer(page: Page): Promise<() => void> {
  let release = () => {}
  const released = new Promise<void>((done) => (release = done))
  let held = false
  await page.route('**/*', async (route) => {
    const request = route.request()
    if (held || request.method() !== 'POST' || !request.headers()['next-action']) return route.fallback()
    held = true
    const response = await route.fetch()
    await released
    await route.fulfill({ response })
  })
  return release
}

async function confirmedOrder() {
  const order = await deliveredOrder(await newCustomer(), [{ slug: 'the-oxford-shirt', colour: 'White', size: 'M' }])
  await db`update orders set status = 'confirmed' where id = ${order.id}`
  await db`delete from shipments where order_id = ${order.id}`
  return order
}

test('a link of the office opens while a note is being added, and so does Back; each note is added once', async ({ page }) => {
  const { id, number } = await confirmedOrder()
  await openOffice(page, `/admin/orders?q=${number}`)
  await main(page).getByRole('link', { name: new RegExp(number) }).first().click()
  await expect(heading(page, new RegExp(number))).toBeVisible()
  // By its role: the customer's page, kept in the document once it is left, has a field of the same name.
  const note = main(page).getByRole('textbox', { name: 'Add a note' })
  const add = main(page).getByRole('button', { name: 'Add note' })
  await interactive(add)

  let answer = await holdNextAnswer(page)
  await note.fill('Please call after 6 pm.')
  await add.click()
  await expect(main(page).getByRole('button', { name: 'Adding note' })).toBeVisible()
  await main(page).getByRole('link', { name: 'Meera Iyer', exact: true }).click()
  await expect(heading(page, 'Meera Iyer')).toBeVisible()
  answer()
  await expect(toast(page, 'Note added.')).toBeVisible()
  await expect(heading(page, 'Meera Iyer')).toBeVisible()

  await page.goBack()
  await expect(heading(page, new RegExp(number))).toBeVisible()
  await expect(main(page).getByText('Please call after 6 pm.')).toHaveCount(1)
  await expect(note).toHaveValue('')
  answer = await holdNextAnswer(page)
  await note.fill('Called at 6.15 pm.')
  await add.click()
  await expect(main(page).getByRole('button', { name: 'Adding note' })).toBeVisible()
  await page.goBack()
  await expect(heading(page, 'Orders')).toBeVisible()
  answer()
  await expect(toast(page, 'Note added.').last()).toBeVisible()
  expect(await db`select body from order_notes where order_id = ${id} order by created_at`).toEqual([{ body: 'Please call after 6 pm.' }, { body: 'Called at 6.15 pm.' }])
})

test('a step refused after its page was left says so on the page opened meanwhile, with the way back', async ({ page }) => {
  const { id, number } = await confirmedOrder()
  await openOffice(page, `/admin/orders/${number}`)
  // A colleague has put the order on hold since the page was opened.
  await db`update orders set held_at = now(), hold_reason = 'Address to be confirmed' where id = ${id}`
  const answer = await holdNextAnswer(page)
  await main(page).getByRole('button', { name: 'Mark as packed' }).click()
  await expect(main(page).getByRole('button', { name: 'Marking as packed' })).toBeVisible()
  await main(page).getByRole('link', { name: 'Meera Iyer', exact: true }).click()
  await expect(heading(page, 'Meera Iyer')).toBeVisible()
  answer()
  const told = page.getByRole('region', { name: 'Notifications' })
  await expect(told.getByText(new RegExp(`^Order ${number}: .*hold`))).toBeVisible()
  await told.getByRole('link', { name: 'Open the page' }).click()
  await expect(heading(page, new RegExp(number))).toBeVisible()
  expect(await db`select status from orders where id = ${id}`).toEqual([{ status: 'confirmed' }])
})

test('a link of the shop opens while the newsletter is being joined, and the thanks are there when they come', async ({ page }) => {
  await page.goto('/products/the-oxford-shirt')
  const footer = page.getByRole('contentinfo')
  const subscribe = footer.getByRole('button', { name: 'Subscribe' })
  await expect(subscribe).toBeEnabled()
  const answer = await holdNextAnswer(page)
  await footer.getByLabel('Email address').fill(`meera.${Date.now()}@example.in`)
  await subscribe.click()
  await expect(footer.getByRole('button', { name: 'Subscribing' })).toBeVisible()
  await main(page).getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link').last().click()
  await expect(heading(page, 'Oxford shirts')).toBeVisible()
  answer()
  await expect(footer.getByText('Thank you for subscribing.')).toBeVisible()
})

test('a link of the shop opens while a shirt is being put in the bag, and the bag tells of it on the page reached', async ({ page }) => {
  await page.goto('/products/the-oxford-shirt')
  const size = page.getByRole('group', { name: /^Size/ }).getByRole('button', { name: /^M( |$)/ })
  await interactive(size)
  await size.click()
  const answer = await holdNextAnswer(page)
  await main(page).getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  await main(page).getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link').last().click()
  await expect(heading(page, 'Oxford shirts')).toBeVisible()
  answer()
  await expect(page.getByRole('dialog', { name: 'Added to your bag' })).toBeVisible()
})

test('a shirt that could not be put in the bag after all is told of on the page reached, with the way back', async ({ page }) => {
  await page.goto('/products/the-poplin-shirt')
  const size = page.getByRole('group', { name: /^Size/ }).getByRole('button', { name: /^XL( |$)/ })
  await interactive(size)
  await size.click()
  // Somebody else buys the last ones since the page was opened.
  const sold = await db<{ id: number; stock: number }[]>`select v.id, v.stock from variants v join products p on p.id = v.product_id where p.slug = 'the-poplin-shirt' and v.size = 'XL'`
  await db`update variants set stock = 0 where id in ${db(sold.map(({ id }) => id))}`
  try {
    const answer = await holdNextAnswer(page)
    await main(page).getByRole('button', { name: 'Add to bag', exact: true }).first().click()
    await main(page).getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link').last().click()
    await expect(heading(page, 'Formal shirts')).toBeVisible()
    answer()
    await expect(toast(page, /^The Poplin Shirt in \w+ could not be added to your bag\. .*sold out/)).toBeVisible()
    await page.getByRole('region', { name: 'Notifications' }).getByRole('link', { name: 'View item' }).click()
    await expect(heading(page, 'The Poplin Shirt')).toBeVisible()
  } finally {
    for (const { id, stock } of sold) await db`update variants set stock = ${stock} where id = ${id}`
  }
})

test('a new password whose dialog was closed before it came is told of, and can be made again', async ({ page }) => {
  const email = `rohan.${Date.now()}@stitchford.com`
  const [rohan] = await db<{ id: string }[]>`insert into staff (email, name, role, password_hash) select ${email}, 'Rohan Das', 'assistant', password_hash from staff where email = 'neha@stitchford.com' returning id`
  await openOffice(page, `/admin/staff/${rohan!.id}`)
  const answer = await holdNextAnswer(page)
  await main(page).getByRole('button', { name: 'Reset password' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Reset password' }).click()
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  answer()
  await expect(toast(page, 'Rohan Das has a new temporary password. The temporary password could not be shown, as the dialog had been closed. Please reset the password to see a new one.')).toBeVisible()

  await main(page).getByRole('button', { name: 'Reset password' }).click()
  await dialog.getByRole('button', { name: 'Reset password' }).click()
  await expect(dialog.getByText('Temporary password for Rohan Das')).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await db`update staff set active = false where id = ${rohan!.id}`
})
