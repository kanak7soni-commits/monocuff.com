import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { expectProfessionalCopy } from './helpers'

/**
 * The product and commerce components, on their style guide page (/styleguide/commerce), which
 * composes them with the seeded catalogue and live stock: the wishlist heart, the size picker's
 * error and focus, the PIN delivery check, the gallery's enlarged view and the size guide.
 */

async function open(page: Page) {
  await page.goto('/styleguide/commerce')
  await expect(page.getByRole('heading', { level: 1, name: 'Commerce' })).toBeVisible()
}

test.describe('commerce components', () => {
  test('read as professional copy and pass an accessibility check', async ({ page }) => {
    await open(page)
    await expect(page).toHaveTitle('Commerce components | Tenter')
    await expectProfessionalCopy(page)
    // @axe-core/playwright types its Page against an older Playwright; the object is the same.
    const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
  })

  test('the wishlist heart changes at once, announces the change and can be undone', async ({ page }) => {
    await open(page)
    const add = page.getByRole('button', { name: 'Add The Field Trench to your wishlist' }).first()
    await expect(add).toHaveAttribute('aria-pressed', 'false')
    await add.click()

    const remove = page.getByRole('button', { name: 'Remove The Field Trench from your wishlist' }).first()
    await expect(remove).toHaveAttribute('aria-pressed', 'true')
    const toasts = page.getByRole('region', { name: 'Notifications' })
    await expect(toasts.getByText('Added to your wishlist')).toBeVisible()
    await expect(toasts.getByText('The Field Trench')).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: 'Added to your wishlist. The Field Trench' })).toHaveCount(1)
    // Every heart for the same product agrees.
    for (const heart of await page.getByRole('button', { name: /The Field Trench (to|from) your wishlist/ }).all()) {
      await expect(heart).toHaveAttribute('aria-pressed', 'true')
    }

    await toasts.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('button', { name: 'Add The Field Trench to your wishlist' }).first()).toHaveAttribute('aria-pressed', 'false')
    await expect(toasts.getByText('Removed from your wishlist')).toBeVisible()

    // The buy box button shows the same state in words.
    const section = page.locator('#wishlist')
    await section.getByRole('button', { name: 'Add to wishlist' }).click()
    await expect(section.getByRole('button', { name: 'In your wishlist' })).toHaveAttribute('aria-pressed', 'true')
    await expect(toasts.getByText('The Moss Crew')).toBeVisible()
  })

  test('Add to bag without a size says so by the sizes and moves focus to them', async ({ page }) => {
    await open(page)
    const box = page.locator('#product')
    await box.getByRole('button', { name: 'Add to bag' }).click()

    await expect(box.getByRole('alert')).toHaveText('Please select a size')
    await expect(box.getByRole('button', { name: 'XS', exact: true })).toBeFocused()
    await expect(box.getByRole('group', { name: 'Size' })).toBeVisible()

    // A sold-out size cannot be added; it offers Notify me instead.
    await box.getByRole('button', { name: 'L Sold out' }).click()
    await expect(box.getByRole('group', { name: 'Size: L' })).toBeVisible()
    await expect(box.getByRole('textbox', { name: 'Email address or mobile number' })).toBeVisible()
    await box.getByRole('button', { name: 'Add to bag' }).click()
    await expect(box.getByRole('alert')).toHaveText('Please choose an available size')

    await box.getByRole('button', { name: 'S', exact: true }).click()
    await expect(box.getByRole('button', { name: 'S', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(box.getByText('S is UK 8 and EU 36.')).toBeVisible()
    await expect(box.getByRole('alert')).toHaveCount(0)
    await box.getByRole('button', { name: 'Add to bag' }).click()
    await expect(box.getByRole('status').filter({ hasText: 'Added to your bag: Ink, size S.' })).toBeVisible()
  })

  test('the PIN check gives dates for 400050, refuses 12345 and remembers the PIN', async ({ page }) => {
    await open(page)
    const section = page.locator('#delivery')
    const pin = section.getByLabel('PIN code')
    const check = section.getByRole('button', { name: 'Check' })

    await pin.fill('12345')
    await check.click()
    await expect(section.getByRole('alert')).toHaveText('Enter a 6-digit PIN code, for example 400050')
    await expect(pin).toBeFocused()
    await expect(pin).toHaveAttribute('aria-invalid', 'true')

    await pin.fill('400050')
    await pin.press('Enter')
    await expect(section.getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()
    await expect(section.getByText(/^Arrives (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) \d{1,2} [A-Z][a-z]+\. Free delivery\.$/)).toBeVisible()
    await expect(section.getByText(/^Express for ₹750 arrives /)).toBeVisible()
    await expect(section.getByRole('button', { name: 'Change the PIN code' })).toBeFocused()
    expect(await page.evaluate(() => window.localStorage.getItem('tenter_pin'))).toBe('400050')

    // Next time, the remembered PIN code is checked straight away.
    await page.reload()
    await expect(page.locator('#product').getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()

    // A PIN code outside the express cities has no express line.
    await section.getByRole('button', { name: 'Change the PIN code' }).click()
    await expect(section.getByLabel('PIN code')).toBeFocused()
    await section.getByLabel('PIN code').fill('403001')
    await section.getByRole('button', { name: 'Check' }).click()
    await expect(section.getByText('Delivering to 403001, North Goa', { exact: true })).toBeVisible()
    await expect(section.getByText('Express delivery is not available to this PIN code.', { exact: true })).toBeVisible()
  })

  test('a photograph opens enlarged, moves with the arrow keys and closes with Esc', async ({ page }) => {
    await open(page)
    const first = page.getByRole('button', { name: /^Enlarge photograph 1 of 6/ }).first()
    await first.click()

    const dialog = page.getByRole('dialog', { name: 'Photographs of The Ink Coat' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('Photograph 1 of 6', { exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
    await expect(dialog.getByRole('img')).toHaveAttribute('alt', /ink-black wool coat/)

    await page.keyboard.press('ArrowRight')
    await expect(dialog.getByText('Photograph 2 of 6', { exact: true })).toBeVisible()
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await expect(dialog.getByText('Photograph 6 of 6', { exact: true })).toBeVisible()

    // Focus stays inside while it is open.
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true)

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: /^Enlarge photograph 6 of 6/ }).first()).toBeFocused()
  })

  test('the size guide shows the chart in centimetres or inches and closes with Esc', async ({ page }) => {
    await open(page)
    await page.getByRole('button', { name: "Women's coat, size S marked" }).click()
    const guide = page.getByRole('dialog', { name: 'Size guide' })
    await expect(guide).toBeVisible()
    await expect(guide.getByText('The Ink Coat', { exact: true })).toBeVisible()
    const table = guide.getByRole('table', { name: 'All measurements in centimetres' })
    await expect(table.getByRole('columnheader', { name: 'UK and India' })).toBeVisible()
    await expect(table.getByRole('row', { name: /^S \(your size\)/ })).toContainText('84')

    await guide.getByRole('button', { name: 'in', exact: true }).click()
    await expect(guide.getByRole('button', { name: 'in', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(guide.getByRole('table', { name: 'All measurements in inches' })).toBeVisible()
    await expect(guide.getByRole('heading', { name: 'How to measure' })).toBeVisible()
    await expect(guide.getByRole('img', { name: /Drawing of the coat laid flat/ })).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(guide).toBeHidden()
    await expect(page.getByRole('button', { name: "Women's coat, size S marked" })).toBeFocused()
  })
})
