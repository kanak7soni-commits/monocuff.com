import { expect, test, tick, type Page } from './base'
import { interactive } from './helpers'
import { db, main, openOffice, putBack, save, toast } from './office'

/*
 * One person on one screen of the office, at 1440 px (desktop) and 390 px (phone): what is typed there
 * is neither lost nor refused when another step of the same screen is taken before it is saved. A new
 * web address and an earlier word wait for it; an earlier version says that it will be lost; a page
 * unpublished, a version restored and an offer paused leave the form at the version they made, so the
 * next save is taken. A link at a page's old address opens the page, and what a screen no longer shows
 * does not stop its save. Every test puts back what it changed.
 */

test.setTimeout(120_000)

const unsaved = (page: Page) => page.getByText(/^Unsaved changes\./)

test.beforeEach(({ page }) => {
  // A test that ends with changes not saved may meet the browser's own question on its next address.
  page.on('dialog', (dialog) => void dialog.accept())
})

test.afterAll(async () => {
  await db.end()
})

/** Gives what the screen shows another web address, through its dialog. */
async function changeAddress(page: Page, slug: string) {
  await main(page).getByRole('button', { name: 'Change address' }).click()
  const dialog = page.getByRole('dialog', { name: 'Change web address' })
  await dialog.getByLabel('New web address').fill(slug)
  await dialog.getByRole('button', { name: 'Change address' }).click()
  await expect(toast(page, /^The web address is now /).last()).toBeVisible()
  await expect(dialog).toBeHidden()
}

/** Puts an editor that keeps drafts back to its first version, and publishes it, where it has changed. */
async function publishStarting(page: Page, path: string, label: string) {
  await openOffice(page, path)
  const restore = main(page).getByRole('button', { name: 'Restore version 1', exact: true })
  if (!(await restore.count())) return
  await interactive(restore)
  await restore.click()
  await page.getByRole('dialog', { name: 'Restore version 1?' }).getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, /[Vv]ersion 1 restored as a draft/)).toBeVisible()
  await main(page).getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, `${label} published.`)).toBeVisible()
}

test('a category: a new web address and an earlier word wait for what is typed, and the next save is taken', async ({ page }) => {
  const [category] = await db<{ id: number; words: string | null }[]>`select id, search_words as words from categories where slug = 'linen-shirts'`
  await openOffice(page, `/admin/categories/${category!.id}`)
  const m = main(page)
  const words = m.getByLabel('Search words')
  const saveChanges = m.getByRole('button', { name: 'Save changes', exact: true })
  const saved = async (text: string) => {
    await words.fill(text)
    await saveChanges.click()
    await expect(unsaved(page)).toHaveCount(0)
    await expect.poll(async () => (await db`select search_words from categories where id = ${category!.id}`)[0]!.search_words).toBe(text || null)
  }
  try {
    await interactive(m.getByRole('button', { name: 'Change address' }))
    await saved('linen, flax')
    await expect(m.getByRole('button', { name: /^Restore search words/ }).first()).toBeVisible()

    await words.fill('linen, flax, summer')
    await expect(unsaved(page)).toBeVisible()
    await expect(m.getByText('Save your changes to change the web address.')).toBeVisible()
    await expect(m.getByRole('button', { name: 'Change address' })).toHaveCount(0)
    await m.getByRole('button', { name: /^Restore search words/ }).first().click()
    await expect(page.getByText('Please save your changes on this screen first, then restore this text.').first()).toBeVisible()
    await expect(words).toHaveValue('linen, flax, summer')
    await saved('linen, flax, summer')

    // Both make a version of their own, and what is typed after them is saved.
    await changeAddress(page, 'linen')
    await expect(m.getByText('/men/linen', { exact: true }).first()).toBeVisible()
    await saved('linen, flax, summer, holidays')
    await m.getByRole('button', { name: /^Restore search words/ }).first().click()
    await expect(words).toHaveValue('linen, flax, summer')
    await saved('linen, flax, summer, resort')
  } finally {
    await openOffice(page, `/admin/categories/${category!.id}`)
    await interactive(m.getByRole('button', { name: 'Change address' }))
    if ((await words.inputValue()) !== (category!.words ?? '')) await saved(category!.words ?? '')
    const [{ slug } = { slug: '' }] = await db<{ slug: string }[]>`select slug from categories where id = ${category!.id}`
    if (slug !== 'linen-shirts') await changeAddress(page, 'linen-shirts')
  }
})

test('a story: words typed before it is unpublished are saved after it, and an earlier version says they will be lost', async ({ page }) => {
  const [story] = await db<{ id: number }[]>`select id from journal_stories where slug = 'caring-for-cotton-and-linen'`
  await openOffice(page, `/admin/site/journal/${story!.id}`)
  const m = main(page)
  const summary = m.getByRole('textbox', { name: 'Summary', exact: true })
  const starting = await summary.inputValue()
  const takeOff = m.getByRole('region', { name: /this story$/ }).filter({ hasText: /Unpublish/ })
  const restoreFirst = m.getByRole('button', { name: 'Restore version 1', exact: true })
  try {
    await interactive(takeOff.getByRole('button', { name: 'Unpublish' }))
    await summary.fill('How to wash, dry and iron your shirts.')
    await takeOff.getByRole('button', { name: 'Unpublish' }).click()
    await page.getByRole('dialog', { name: /^Unpublish / }).getByRole('button', { name: 'Unpublish story' }).click()
    await expect(toast(page, 'Story unpublished. Its content is kept as a draft.')).toBeVisible()
    await expect(summary).toHaveValue('How to wash, dry and iron your shirts.')
    await m.getByRole('button', { name: 'Save draft', exact: true }).click()
    await expect(toast(page, /^Story draft saved\./)).toBeVisible()
    await expect(unsaved(page)).toHaveCount(0)

    // An earlier version, with words typed: asked first. Cancel leaves them.
    await summary.fill('How to wash, dry and store your shirts.')
    await restoreFirst.click()
    const question = page.getByRole('dialog', { name: 'Restore version 1?' })
    await expect(question).toContainText('Your unsaved changes on this screen will be lost.')
    await question.getByRole('button', { name: 'Cancel' }).click()
    await expect(question).toBeHidden()
    await expect(summary).toHaveValue('How to wash, dry and store your shirts.')
    await m.getByRole('button', { name: 'Save draft', exact: true }).click()
    await expect(unsaved(page)).toHaveCount(0)
    await restoreFirst.click()
    await expect(question).toBeVisible()
    await expect(question).not.toContainText('Your unsaved changes')
    await question.getByRole('button', { name: 'Restore version 1' }).click()
    await expect(toast(page, /^Version 1 restored as a draft\./)).toBeVisible()
    await expect(summary).toHaveValue(starting)
    await summary.fill('How to wash, dry and iron your shirts at home.')
    await m.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Story published.')).toBeVisible()
    await expect(unsaved(page)).toHaveCount(0)
  } finally {
    await openOffice(page, `/admin/site/journal/${story!.id}`)
    await interactive(restoreFirst)
    await summary.fill(starting)
    await m.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Story published.')).toBeVisible()
  }
})

test('a page: words typed before it is unpublished are published with it again', async ({ page, browser }) => {
  const [faqs] = await db<{ id: number }[]>`select id from content_pages where href = '/help/faqs'`
  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await openOffice(page, `/admin/site/pages/${faqs!.id}`)
  const m = main(page)
  const intro = m.getByRole('textbox', { name: /^Introduction/ })
  const starting = await intro.inputValue()
  const takeOff = m.getByRole('region', { name: /this page$/ }).filter({ hasText: /Unpublish/ })
  const publish = async () => {
    await m.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(unsaved(page)).toHaveCount(0)
    await expect.poll(async () => (await db`select status from content_pages where id = ${faqs!.id}`)[0]!.status).toBe('published')
  }
  try {
    await interactive(takeOff.getByRole('button', { name: 'Unpublish' }))
    await intro.fill('Answers to the questions we are asked most often.')
    await takeOff.getByRole('button', { name: 'Unpublish' }).click()
    await page.getByRole('dialog', { name: 'Unpublish /help/faqs?' }).getByRole('button', { name: 'Unpublish page' }).click()
    await expect(toast(page, 'Page /help/faqs unpublished. Its content is kept as a draft.')).toBeVisible()
    expect((await shop.goto('/help/faqs'))?.status()).toBe(404)
    await expect(intro).toHaveValue('Answers to the questions we are asked most often.')
    await publish()
    expect((await shop.goto('/help/faqs'))?.status()).toBe(200)
    await expect(main(shop).getByText('Answers to the questions we are asked most often.')).toBeVisible()
  } finally {
    await openOffice(page, `/admin/site/pages/${faqs!.id}`)
    await interactive(takeOff.or(m.getByRole('region', { name: 'Remove this page' })).getByRole('button').first())
    await intro.fill(starting)
    await publish()
    await shop.close()
  }
})

test('a discount: terms typed before it is paused, or applied again, are saved after it', async ({ page }) => {
  const [code] = await db<{ id: number }[]>`select id from discounts where code = 'WELCOME10'`
  const stored = async () => (await db<{ active: boolean; limit: number | null }[]>`select active, total_limit as limit from discounts where id = ${code!.id}`)[0]
  await openOffice(page, `/admin/discounts/${code!.id}`)
  const m = main(page)
  const uses = m.getByLabel(/^Total uses/)
  const saveChanges = async () => {
    await m.getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect(toast(page, 'WELCOME10 saved.').last()).toBeVisible()
    await expect(unsaved(page)).toHaveCount(0)
  }
  try {
    await interactive(m.getByRole('button', { name: 'Pause' }))
    await uses.fill('500')
    await m.getByRole('button', { name: 'Pause' }).click()
    await expect(m.getByRole('button', { name: 'Resume' })).toBeVisible()
    await expect(uses).toHaveValue('500')
    await saveChanges()
    expect(await stored()).toEqual({ active: false, limit: 500 })

    await uses.fill('600')
    await m.getByRole('button', { name: 'Resume' }).click()
    await expect(m.getByRole('button', { name: 'Pause' })).toBeVisible()
    await expect(uses).toHaveValue('600')
    await saveChanges()
    expect(await stored()).toEqual({ active: true, limit: 600 })
  } finally {
    await openOffice(page, `/admin/discounts/${code!.id}`)
    const resume = m.getByRole('button', { name: 'Resume' })
    await interactive(m.getByRole('button', { name: /^(Pause|Resume)$/ }))
    if (await resume.isVisible()) await resume.click()
    await expect(m.getByRole('button', { name: 'Pause' })).toBeVisible()
    if (await uses.inputValue()) {
      await uses.fill('')
      await saveChanges()
    }
  }
})

test('a link at a story’s old address opens the story and counts as a link to it', async ({ page, browser }) => {
  const [story] = await db<{ id: number }[]>`select id from journal_stories where slug = 'caring-for-cotton-and-linen'`
  const [about] = await db<{ id: number }[]>`select id from content_pages where href = '/about'`
  const m = main(page)
  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  const linkedFrom = m.getByRole('region', { name: /this story$/ }).last()
  try {
    await openOffice(page, `/admin/site/journal/${story!.id}`)
    await interactive(m.getByRole('button', { name: 'Change address' }))
    await changeAddress(page, 'caring-for-your-shirts')
    // Where it was linked the new address stands now, and the old one leads on.
    await shop.goto('/help/faqs')
    await expect(main(shop).locator('a[href^="/journal/caring-for-"]').first()).toHaveAttribute('href', '/journal/caring-for-your-shirts')
    await shop.goto('/journal/caring-for-cotton-and-linen')
    await expect(shop).toHaveURL(/\/journal\/caring-for-your-shirts$/)

    // Typed at the old address afterwards, as from a printed leaflet.
    await openOffice(page, `/admin/site/pages/${about!.id}`)
    await interactive(m.getByRole('button', { name: 'Add section', exact: true }))
    const intro = m.getByRole('textbox', { name: /^Introduction/ })
    await intro.fill(`${(await intro.inputValue()).trim()} Read [how to care for them](/journal/caring-for-cotton-and-linen).`)
    await m.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Page /about published.')).toBeVisible()
    await shop.goto('/about')
    await main(shop).getByRole('link', { name: 'how to care for them' }).click()
    await expect(shop).toHaveURL(/\/journal\/caring-for-your-shirts$/)
    await expect(shop.getByRole('heading', { level: 1 })).toBeVisible()

    await openOffice(page, `/admin/site/journal/${story!.id}`)
    await expect(linkedFrom).toContainText('It can be removed once nothing links to it or features it.')
    await expect(linkedFrom.getByRole('link', { name: 'About Stitchford (page)' })).toBeVisible()
  } finally {
    await publishStarting(page, `/admin/site/pages/${about!.id}`, 'Page /about')
    await openOffice(page, `/admin/site/journal/${story!.id}`)
    await interactive(m.getByRole('button', { name: 'Change address' }))
    const [{ slug } = { slug: '' }] = await db<{ slug: string }[]>`select slug from journal_stories where id = ${story!.id}`
    if (slug !== 'caring-for-cotton-and-linen') await changeAddress(page, 'caring-for-cotton-and-linen')
    await shop.close()
  }
})

test('a WhatsApp number half typed stops nothing once WhatsApp is not offered', async ({ page, browser }) => {
  const m = main(page)
  await openOffice(page, '/admin/settings/contact')
  const offered = m.getByRole('combobox', { name: 'WhatsApp', exact: true })
  try {
    await interactive(m.getByRole('button', { name: 'Save changes', exact: true }))
    await offered.selectOption({ label: 'Offered' })
    await m.getByLabel(/^WhatsApp number/).fill('98200')
    await offered.selectOption({ label: 'Not offered' })
    await expect(m.getByLabel(/^WhatsApp number/)).toHaveCount(0)
    await save(page, 'Contact and legal details')
  } finally {
    await putBack(browser, { 'settings.contact': '/admin/settings/contact' })
  }
})

test('a name too long for a social page stops nothing once a service that has its own is chosen', async ({ page }) => {
  const m = main(page)
  await openOffice(page, '/admin/site/menus')
  try {
    const social = m.getByRole('group', { name: 'Social media pages', exact: true })
    await interactive(social.getByRole('button', { name: 'Add page' }))
    await social.getByRole('button', { name: 'Add page' }).click()
    await social.getByLabel('Service').selectOption('other')
    await social.getByLabel('Name').fill('Our shirts and stories on Threads')
    await social.getByLabel('Address').fill('https://www.instagram.com/stitchford')
    await social.getByLabel('Service').selectOption('instagram')
    await expect(social.getByLabel('Name')).toHaveCount(0)
    await m.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Menus and footer published.')).toBeVisible()
  } finally {
    await publishStarting(page, '/admin/site/menus', 'Menus and footer')
  }
})

test('words too long for the link to Shop the look stop nothing once one product is left', async ({ page }) => {
  const m = main(page)
  await openOffice(page, '/admin/site/home/men')
  try {
    const look = m.getByRole('group', { name: 'Shop the look', exact: true })
    const add = look.locator('..').getByRole('button', { name: 'Add products' })
    await interactive(add)
    await add.click()
    const drawer = page.getByRole('dialog', { name: 'Add products' })
    for (const name of ['The Oxford Shirt', 'The Linen Shirt']) {
      await drawer.getByRole('searchbox', { name: 'Search products' }).fill(name)
      await tick(drawer.getByRole('checkbox', { name: new RegExp(`^${name}`) }).first())
    }
    await drawer.getByRole('button', { name: 'Add 2 products' }).click()
    await expect(drawer).toBeHidden()
    const words = m.getByLabel(/^Link text under the photograph/)
    await words.fill('Shop every shirt that is worn in this photograph today')
    await look.getByRole('button', { name: 'Remove the Linen Shirt' }).click()
    await expect(words).toHaveCount(0)
    await m.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Home page published.')).toBeVisible()
  } finally {
    await publishStarting(page, '/admin/site/home/men', 'Home page')
  }
})
