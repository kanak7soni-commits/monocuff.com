import type { Route } from '@playwright/test'
import { expect, test, type Page } from './base'
import { addToBag, db, main, openCheckout, openOffice, toast } from './office'
import { interactive, listenTo } from './helpers'

/*
 * A slow connection, and a customer or a colleague who goes on to the next thing before the last has been answered
 * (src/ui/still-there.ts): the answer leaves the keyboard where they are typing, closes nothing they have opened, and
 * says what became of the last step in another way.
 */

/** The next request like this one waits: `asked` once it has been made, and `answer()` lets it through. */
async function holdNext(page: Page, like: (route: Route) => boolean = (route) => route.request().method() === 'POST') {
  let sent = () => {}
  let answer = () => {}
  const asked = new Promise<void>((resolve) => (sent = resolve))
  const answered = new Promise<void>((resolve) => (answer = resolve))
  let held = false
  await page.route('**/*', async (route) => {
    if (held || !like(route)) return route.fallback()
    held = true
    sent()
    await answered
    await route.continue()
  })
  return { asked, answer }
}

/** What is typed goes on in this field, after the words already there. */
async function stillTypingIn(page: Page, field: ReturnType<Page['getByLabel']>, typed: string, next: string) {
  await expect(field).toBeFocused()
  await page.keyboard.type(next)
  await expect(field).toHaveValue(typed + next)
}

test.describe('in the office', () => {
  const sizesOf = (slug: string) => db<{ id: number; stock: number }[]>`
    select v.id, v.stock from variants v join products p on p.id = v.product_id where p.slug = ${slug} order by v.id limit 2`
  const row = (page: Page, id: number) => main(page).getByRole('row').filter({ has: page.locator(`a[href="/admin/stock/${id}"]`) })

  test('the stock of the next size is typed on while the last is being saved, whether that is saved or refused', async ({ page }) => {
    const [first, second] = await sizesOf('the-everyday-oxford-14')
    await openOffice(page, '/admin/stock?q=Everyday+Oxford+14')
    const quantity = (id: number) => row(page, id).getByLabel('Quantity received')
    const start = async (id: number, pieces: string) => {
      await row(page, id).locator('summary').click()
      await quantity(id).fill(pieces)
    }
    /** Saves, and closes the form, which covers the rows below it on a computer. */
    const save = async (id: number) => {
      await row(page, id).getByRole('button', { name: /^Save adjustment/ }).click()
      await page.keyboard.press('Escape')
    }

    await start(first!.id, '6')
    const saved = await holdNext(page)
    await save(first!.id)
    await saved.asked
    await start(second!.id, '1')
    saved.answer()
    await expect(toast(page, new RegExp(`now has ${first!.stock + 6} in stock\\.$`))).toBeVisible()
    await stillTypingIn(page, quantity(second!.id), '1', '2')
    // The list with the new stock has been drawn: sent before, the next step would hold it back until its own answer.
    await expect(quantity(first!.id)).toBeEnabled()

    // Refused, this time: told by the name of its form.
    const refused = await holdNext(page)
    await quantity(second!.id).fill('')
    await save(second!.id)
    await refused.asked
    await start(first!.id, '3')
    refused.answer()
    await expect(toast(page, /^Adjust the stock of .+: .+/)).toBeVisible()
    await stillTypingIn(page, quantity(first!.id), '3', '4')
    await page.unrouteAll()
  })

  test('a price refused once another form of the product is being filled in is named in a message', async ({ page }) => {
    await openOffice(page, '/admin/products/the-everyday-oxford-13')
    const price = main(page).getByRole('form', { name: 'Price' })
    await price.getByLabel('Price', { exact: true }).fill('1.5')
    const held = await holdNext(page)
    await price.getByRole('button', { name: 'Save price' }).click()
    await held.asked
    const size = main(page).getByRole('form', { name: 'Add size' }).getByLabel('New size')
    await size.fill('4')
    held.answer()
    await expect(toast(page, /^Price: .*rupees/)).toBeVisible()
    await stillTypingIn(page, size, '4', 'XL')
    // Its field still says why, for whoever comes back to it.
    await expect(price.getByLabel('Price', { exact: true })).toHaveAttribute('aria-invalid', 'true')
    await page.unrouteAll()
  })

  test('a refusal that comes while another field of the same long form is typed in leaves the words where they belong', async ({ page }) => {
    await openOffice(page, '/admin/settings/contact')
    const m = main(page)
    const email = m.getByLabel('Email address').first()
    const legal = m.getByLabel('Legal name')
    await email.fill('help@')
    const held = await holdNext(page)
    await m.getByRole('button', { name: 'Save changes' }).click()
    await held.asked
    await legal.fill('Second Floor')
    held.answer()
    await expect(toast(page, /email address/i)).toBeVisible()
    await stillTypingIn(page, legal, 'Second Floor', ', Industrial Estate')
    await expect(email).toHaveValue('help@')
    await expect(email).toHaveAttribute('aria-invalid', 'true')
    await page.unrouteAll()
  })
})

test.describe('in the shop', () => {
  test('the delivery address is typed on while a discount code is looked up, and the code is read out', async ({ page }) => {
    await addToBag(page, 'the-linen-shirt', 'M')
    await openCheckout(page)
    const phone = page.viewportSize()!.width < 1080
    if (phone) await page.getByRole('button', { name: /Show order summary/ }).click()
    await page.getByRole('button', { name: 'Add a discount code' }).filter({ visible: true }).click()
    const code = page.getByRole('textbox', { name: 'Discount code' }).filter({ visible: true })
    await expect(code).toBeFocused()
    await code.fill('welcome10')
    const heard = await listenTo(page)
    const held = await holdNext(page)
    await page.keyboard.press('Enter')
    await held.asked
    const name = main(page).getByLabel('Full name')
    await name.fill('Meera')
    held.answer()
    await expect(page.getByText('WELCOME10 applied').filter({ visible: true }).first()).toBeVisible()
    await stillTypingIn(page, name, 'Meera', ' Iyer')
    await expect.poll(() => heard.join('. ')).toContain('WELCOME10 applied')

    // A code that is not one: said beside its field, which does not take the keyboard.
    await page.getByRole('button', { name: 'Remove code WELCOME10' }).filter({ visible: true }).click()
    await page.getByRole('button', { name: 'Add a discount code' }).filter({ visible: true }).click()
    await code.fill('nosuchcode')
    const next = await holdNext(page)
    await page.keyboard.press('Enter')
    await next.asked
    await name.fill('Meera')
    next.answer()
    await expect(page.getByText('This code is not recognised. Please check it and try again.').filter({ visible: true })).toBeVisible()
    await stillTypingIn(page, name, 'Meera', ' Iyer')
    await page.unrouteAll()
  })

  test('a PIN code is typed while an item is being added, and a message says so in place of the open bag', async ({ page }) => {
    await page.goto('/products/the-linen-shirt')
    const size = page.getByRole('group', { name: /^Size(: \S+)?$/ }).getByRole('button', { name: 'M', exact: true })
    await interactive(size)
    await size.click()
    await expect(page.getByRole('group', { name: 'Size: M' })).toBeVisible()
    const held = await holdNext(page)
    await main(page).getByRole('button', { name: 'Add to bag', exact: true }).first().click()
    await held.asked
    const code = page.getByRole('region', { name: 'Delivery and returns' }).getByLabel('PIN code')
    await code.fill('4000')
    held.answer()
    await expect(toast(page, 'Added to your bag')).toBeVisible()
    await expect(toast(page, /^The Linen Shirt, \w+, size M \(40\)$/)).toBeVisible()
    await stillTypingIn(page, code, '4000', '50')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.getByRole('region', { name: 'Notifications' }).getByRole('link', { name: /^View bag/ }).click()
    await expect(page).toHaveURL(/\/bag$/)
    await expect(main(page).getByText(/^Quantity of the Linen Shirt in \w+: 1$/)).toBeAttached()
    await page.unrouteAll()
  })

  test('an item leaves the open bag while the customer goes on to the next, and that is read out', async ({ page }) => {
    await addToBag(page, 'the-linen-shirt', 'M')
    await addToBag(page, 'the-oxford-shirt', 'M')
    const bag = page.getByRole('dialog')
    const heard = await listenTo(page)
    const held = await holdNext(page)
    await bag.getByRole('button', { name: /^Remove the Oxford Shirt/ }).click()
    await held.asked
    const next = bag.getByRole('button', { name: /^Increase quantity of the Linen Shirt/ })
    await next.focus()
    held.answer()
    await expect(bag.getByRole('button', { name: /^Remove the Oxford Shirt/ })).toHaveCount(0)
    await expect(next).toBeFocused()
    await expect.poll(() => heard.join('. ')).toMatch(/The Oxford Shirt in \w+ has been removed from your bag/)
    await page.unrouteAll()
  })

  test('a size is chosen while a PIN code is checked, and keeps the keyboard', async ({ page }) => {
    await page.goto('/products/the-oxford-shirt')
    const delivery = page.getByRole('region', { name: 'Delivery and returns' })
    const check = delivery.getByRole('button', { name: 'Check' })
    await interactive(check)
    await delivery.getByLabel('PIN code').fill('400050')
    const held = await holdNext(page)
    await check.click()
    await held.asked
    await page.getByRole('group', { name: /^Size(: \S+)?$/ }).getByRole('button', { name: 'L', exact: true }).click()
    await expect(page.getByRole('group', { name: 'Size: L' }).getByRole('button', { name: 'L', exact: true })).toBeVisible()
    held.answer()
    await expect(delivery.getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()
    await expect(page.locator(':focus')).toHaveText(/^L/)
    await page.unrouteAll()
  })

  test('a discount code is typed on while an item is being removed from the bag', async ({ page }) => {
    await addToBag(page, 'the-linen-shirt', 'M')
    await addToBag(page, 'the-oxford-shirt', 'M')
    await page.goto('/bag')
    const remove = main(page).getByRole('button', { name: /^Remove the Oxford Shirt/ })
    await interactive(remove)
    const heard = await listenTo(page)
    const held = await holdNext(page)
    await remove.click()
    await held.asked
    await main(page).getByRole('button', { name: 'Add a discount code' }).click()
    const code = main(page).getByRole('textbox', { name: 'Discount code' })
    await code.fill('WELCOME')
    held.answer()
    await expect(main(page).getByText(/^The Oxford Shirt in \w+ has been removed from your bag\./)).toBeVisible()
    await stillTypingIn(page, code, 'WELCOME', '10')
    await expect.poll(() => heard.join('. ')).toContain('has been removed from your bag')
    await page.unrouteAll()
  })

  test('the search is typed in while the newsletter form is being answered at the foot of the page', async ({ page }) => {
    await page.goto('/help')
    const footer = page.getByRole('contentinfo')
    const join = footer.getByRole('button', { name: /^(Join|Subscribe)/ })
    await interactive(join)
    await footer.getByLabel('Email address').fill('meera@example')
    const held = await holdNext(page)
    await join.click()
    await held.asked
    const open = page.getByRole('banner').getByRole('button', { name: /^Search/ }).filter({ visible: true }).first()
    await interactive(open)
    await open.click()
    const search = page.getByRole('dialog', { name: 'Search' }).getByRole('searchbox')
    await search.fill('lin')
    held.answer()
    await expect(footer.getByText(/^Enter .*email address/)).toBeAttached()
    await stillTypingIn(page, search, 'lin', 'en')
    await page.unrouteAll()
  })
})
