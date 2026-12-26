import { expect, signedIn, test, type Locator, type Page } from './base'
import { db } from './db'
import { interactive, listenTo } from './helpers'
import { anotherAddress } from './office'

/*
 * How every office editor treats the person using it, at 1440 px (desktop) and 390 px (phone): a
 * save keeps focus on the button pressed; leaving a screen with changes not saved, by a link in the
 * office, asks first (the announcement, a product's details, its stock); words typed while a save is on its way
 * stay unsaved, and restored later they leave what a colleague has saved since as it is; a form that is
 * left once saved holds its fields; each Restore in a history names its
 * version, and its question reads as a sentence; a field's problem clears once the field is
 * changed, and a refused fabric moves focus to the faulty field; facts and links read in plain
 * words beside the fields that hold them; a screen an assistant cannot change says so; on a phone
 * the choices read in full and the small controls are 44 px targets; Enter in a field saves the draft and opens
 * nothing; the field a choice leads to is ready to type in once its window has closed, however long that takes;
 * a mistake in a section closed by hand is shown; the letters of a description are counted aloud only near
 * its limit; a screen opened again by Back shows what it works with; and the next person to sign in at the same
 * computer is offered nothing of what the one before had typed or opened. Every test puts back what it
 * changed, through the office.
 */

const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const
/** The announcement's starting words as stored, its promise and days as facts (STITCHFORD.md §5, §8). */
const STARTING_ANNOUNCEMENT = '{{freeDeliveryPromise}}, and {{returnsPhrase}}.'

test.beforeEach(async ({ page }) => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  // A test that ends with changes not saved may meet the browser's own question on its next address.
  page.on('dialog', (dialog) => void dialog.accept())
})

async function signIn(page: Page, who: keyof typeof EMAIL, path: string) {
  await page.goto(path)
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  await page.getByLabel('Email address').fill(EMAIL[who])
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await signedIn(page)
}

function toast(page: Page, text: string | RegExp) {
  return page.getByRole('region', { name: 'Notifications' }).getByText(text).last()
}

const office = (page: Page) => page.getByRole('navigation', { name: 'Stitchford office' })

/**
 * The history's row for the starting content. The history lists the latest ten versions first: in a
 * whole run, after every spec's changes to the same screen, the starting version may be among the
 * older ones, shown with "Show all".
 */
async function startingVersion(page: Page) {
  const starting = page.getByRole('listitem').filter({ hasText: 'Starting content' })
  const showAll = page.getByRole('button', { name: /^Show all \d+ versions$/ })
  await expect(starting.or(showAll).first()).toBeVisible()
  if (!(await starting.count())) await showAll.click()
  return starting
}

/** Puts the announcement back to its first version through its history. */
async function restoreAnnouncement(page: Page) {
  await page.goto('/admin/site/announcement')
  const [row] = await db<{ text: string }[]>`select published->>'text' as text from site_documents where key = 'settings.announcement'`
  if (row?.text === STARTING_ANNOUNCEMENT) return
  await (await startingVersion(page)).getByRole('button', { name: /^Restore version 1$/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, /version 1 restored/)).toBeVisible()
}

/** Each choice of a select, and whether its words fit inside the closed control (a select cuts off what does not fit). */
async function choicesThatDoNotFit(select: Locator) {
  // One still hidden, on a page whose parts are arriving, has no room at all.
  await expect(select).toBeVisible()
  return select.evaluate((element: HTMLSelectElement) => {
    const style = getComputedStyle(element)
    const context = document.createElement('canvas').getContext('2d')!
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const room = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    return [...element.options].filter((option) => context.measureText(option.text).width > room).map((option) => option.text)
  })
}

/** What a touch this far from the control's middle reaches: '' for the control itself, else what it reaches instead. */
function missedBy(control: Locator, dx: number, dy: number) {
  return control.evaluate(
    (element, [x, y]) => {
      // elementFromPoint only sees the viewport.
      element.scrollIntoView({ block: 'center', inline: 'center' })
      const box = element.getBoundingClientRect()
      const hit = document.elementFromPoint(box.left + box.width / 2 + x!, box.top + box.height / 2 + y!)
      if (hit && (hit === element || element.contains(hit))) return ''
      return hit ? `${hit.tagName.toLowerCase()} "${(hit.textContent ?? '').trim().slice(0, 40)}" at ${Math.round(box.top)}` : `nothing at ${Math.round(box.top)}`
    },
    [dx, dy],
  )
}

test('a save keeps focus on the button pressed, and each Restore names its version and asks in a sentence', async ({ page }) => {
  await signIn(page, 'manager', '/admin/site/announcement')
  const longLine = page.getByRole('region', { name: 'Usual announcement' }).getByLabel('Full text')
  const save = page.getByRole('button', { name: 'Save changes', exact: true })
  try {
    for (const words of ['Free size exchanges on every shirt this winter.', 'New linen shirts arrive every week this winter.']) {
      await longLine.fill(words)
      await save.focus()
      await page.keyboard.press('Enter')
      await expect(page.getByText(/^Unsaved changes\./)).toHaveCount(0)
      await expect(page.getByText(/Last changed today at .* by Arjun Shah\./)).toBeVisible()
      // The button keeps focus, so the next Tab goes on from where the person was.
      await expect(save).toBeFocused()
    }

    // Every Restore names its version for a screen reader (the visible word stays Restore).
    const restores = page.getByRole('button', { name: /^Restore version \d+$/ })
    expect(await restores.count()).toBeGreaterThanOrEqual(2)
    await expect(page.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0)
    const names = await restores.allTextContents()
    expect(new Set(names).size).toBe(names.length)
    await expect(restores.first()).toHaveText(/^Restore version \d+$/)
    expect(await restores.first().evaluate((button) => button.querySelector('.visually-hidden')?.textContent)).toMatch(/^ version \d+$/)

    // The question reads as a sentence: no brackets, nothing capitalised in the middle.
    await (await startingVersion(page)).getByRole('button', { name: /^Restore version 1$/ }).click()
    const dialog = page.getByRole('dialog')
    const question = dialog.getByText(/will be restored as a new version\./)
    await expect(question).toHaveText(/^Version 1, published (today|yesterday|on \d{1,2} [A-Z][a-z]+) at \d{1,2}(:\d{2})? (am|pm) during initial setup, will be restored as a new version\./)
    await expect(question).not.toHaveText(/[()]|Today|Yesterday/)
    await dialog.getByRole('button', { name: 'Restore version 1' }).click()
    await expect(toast(page, /version 1 restored/)).toBeVisible()
    await expect(longLine).toHaveValue(STARTING_ANNOUNCEMENT)
  } finally {
    await restoreAnnouncement(page)
  }
})

test('leaving a screen with changes not saved, by a link in the office, asks first; with nothing changed it does not', async ({ page }) => {
  await signIn(page, 'manager', '/admin/site/announcement')
  const longLine = page.getByRole('region', { name: 'Usual announcement' }).getByLabel('Full text')
  const ask = page.getByRole('dialog', { name: 'Leave without saving?' })

  // Nothing changed: the link simply goes.
  await office(page).getByRole('link', { name: 'Pages', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Pages' })).toBeVisible()

  await office(page).getByRole('link', { name: 'Announcement', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/site\/announcement$/)
  await longLine.fill('Words that are never saved.')
  await office(page).getByRole('link', { name: 'Pages', exact: true }).click()
  await expect(ask).toBeVisible()
  await expect(ask).toContainText('Your unsaved changes on this page will be lost.')
  // Stay keeps the screen and what was typed.
  await ask.getByRole('button', { name: 'Stay on this page' }).click()
  await expect(ask).toBeHidden()
  await expect(page).toHaveURL(/\/admin\/site\/announcement$/)
  await expect(longLine).toHaveValue('Words that are never saved.')
  // Esc is Stay too.
  await office(page).getByRole('link', { name: 'Pages', exact: true }).click()
  await expect(ask).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(ask).toBeHidden()
  await expect(page).toHaveURL(/\/admin\/site\/announcement$/)

  // Leave without saving goes where the link pointed; nothing was saved, and the words are gone from the screen left.
  await office(page).getByRole('link', { name: 'Pages', exact: true }).click()
  await ask.getByRole('button', { name: 'Leave without saving' }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Pages' })).toBeVisible()
  await office(page).getByRole('link', { name: 'Announcement', exact: true }).click()
  await expect(longLine).toHaveValue(STARTING_ANNOUNCEMENT)

  // A product's details (a form of its own, without the save bar) ask the same.
  await page.goto('/admin/products/the-pinstripe-shirt/details')
  const details = page.getByRole('form', { name: 'Product details' })
  await details.getByLabel('Name', { exact: true }).fill('The Pinstripe Shirt, renamed')
  await office(page).getByRole('link', { name: 'Stock', exact: true }).click()
  await expect(ask).toBeVisible()
  await ask.getByRole('button', { name: 'Stay on this page' }).click()
  await expect(page).toHaveURL(/\/admin\/products\/the-pinstripe-shirt\/details$/)
  await expect(details.getByLabel('Name', { exact: true })).toHaveValue('The Pinstripe Shirt, renamed')
  await office(page).getByRole('link', { name: 'Stock', exact: true }).click()
  await ask.getByRole('button', { name: 'Leave without saving' }).click()
  await expect(page).toHaveURL(/\/admin\/stock$/)
  await page.goBack()
  await expect(details.getByLabel('Name', { exact: true })).toHaveValue('The Pinstripe Shirt')
  const [product] = await db<{ name: string }[]>`select name from products where slug = 'the-pinstripe-shirt'`
  expect(product!.name).toBe('The Pinstripe Shirt')

  // So do counts typed in its stock, and once they are given up the browser asks nothing more.
  await page.goto('/admin/products/the-linen-shirt/stock')
  await page.getByRole('form', { name: 'Update stock' }).getByRole('textbox', { name: /: White, size M$/ }).fill('5')
  const asked: string[] = []
  page.on('dialog', (native) => void asked.push(native.type()))
  await office(page).getByRole('link', { name: 'Products', exact: true }).click()
  await expect(ask).toBeVisible()
  await ask.getByRole('button', { name: 'Leave without saving' }).click()
  await expect(page).toHaveURL(/\/admin\/products$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible()
  expect(asked).toEqual([])
})

/** Holds what the page sends (a save) on its way until `release` is called. */
async function holdSaves(page: Page) {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/admin/**', async (route) => {
    if (route.request().method() === 'POST') await held
    await route.continue()
  })
  return release
}

test('words typed while a save is on its way stay unsaved: marked, asked about on leaving, kept in the browser, and in the next save', async ({ page }) => {
  const [faqs] = await db<{ id: number }[]>`select id from content_pages where href = '/help/faqs'`
  const drafted = async () => (await db<{ intro: string | null }[]>`select draft->>'intro' as intro from content_pages where id = ${faqs!.id}`)[0]!.intro
  await signIn(page, 'manager', `/admin/site/pages/${faqs!.id}`)
  const intro = page.getByRole('textbox', { name: /^Introduction/ })
  const save = page.getByRole('button', { name: 'Save draft', exact: true })
  const unsaved = page.getByText(/^Unsaved changes\./)
  const was = await intro.inputValue()
  const release = await holdSaves(page)
  try {
    await intro.fill('First sentence.')
    await save.click()
    await expect(page.getByRole('button', { name: 'Saving draft', exact: true })).toBeVisible()
    await intro.fill('First sentence. Second sentence.')
    release()
    // The save took the first sentence only, and the bar goes on saying that the rest is unsaved.
    await expect(toast(page, /^Page draft saved\./)).toBeVisible()
    expect(await drafted()).toBe('First sentence.')
    await expect(intro).toHaveValue('First sentence. Second sentence.')
    await expect(unsaved).toBeVisible()
    const ask = page.getByRole('dialog', { name: 'Leave without saving?' })
    await office(page).getByRole('link', { name: 'Announcement', exact: true }).click()
    await expect(ask).toContainText('They are kept in this browser, and offered to you when you open this screen again.')
    await ask.getByRole('button', { name: 'Stay on this page' }).click()
    await expect(ask).toBeHidden()

    // The page loaded again by mistake: the words are offered, and the next save takes them.
    await page.reload()
    await expect(page.getByText('You have unsaved changes on this screen.')).toBeVisible()
    await expect(intro).toHaveValue('First sentence.')
    // The words on offer keep their place in the browser, so leaving says that any typed now would be lost.
    await intro.fill('Typed instead.')
    await office(page).getByRole('link', { name: 'Announcement', exact: true }).click()
    await expect(ask).toContainText('Your unsaved changes on this page will be lost.')
    await ask.getByRole('button', { name: 'Stay on this page' }).click()
    await expect(ask).toBeHidden()
    await page.getByRole('button', { name: 'Restore changes' }).click()
    await expect(intro).toHaveValue('First sentence. Second sentence.')
    await save.click()
    await expect(unsaved).toHaveCount(0)
    expect(await drafted()).toBe('First sentence. Second sentence.')
  } finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
  }
  // Put back: the draft is discarded, and the shop never changed.
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await page.getByRole('dialog', { name: 'Discard changes?' }).getByRole('button', { name: 'Discard changes' }).click()
  await expect(toast(page, /^Page changes discarded\./)).toBeVisible()
  await expect(intro).toHaveValue(was)
})

test('words restored after a colleague has saved the same page bring back what was typed, and leave the colleague’s changes as they are', async ({ page, browser }) => {
  const [faqs] = await db<{ id: number }[]>`select id from content_pages where href = '/help/faqs'`
  const drafted = async () => (await db<{ intro: string | null; description: string | null }[]>`select draft->>'intro' as intro, draft->>'description' as description from content_pages where id = ${faqs!.id}`)[0]
  const path = `/admin/site/pages/${faqs!.id}`
  const intro = (of: Page) => of.getByRole('textbox', { name: /^Introduction/ })
  const description = (of: Page) => of.getByLabel('Description for search engines')
  const save = (of: Page) => of.getByRole('button', { name: 'Save draft', exact: true })
  await signIn(page, 'manager', path)
  const was = await intro(page).inputValue()
  await intro(page).fill('The introduction as the manager wrote it.')

  const colleague = await browser.newPage()
  await signIn(colleague, 'owner', path)
  await description(colleague).fill('The description as the owner wrote it.')
  await save(colleague).click()
  await expect(toast(colleague, /^Page draft saved\./)).toBeVisible()
  await colleague.close()

  // Refused, naming the colleague; the latest version has the owner's words, and the manager's are offered.
  await save(page).click()
  await page.getByRole('button', { name: 'Open latest version' }).click()
  await expect(description(page)).toHaveValue('The description as the owner wrote it.')
  await expect(intro(page)).toHaveValue(was)
  await expect(page.getByText('Only the parts you had changed are restored.')).toBeVisible()
  await page.getByRole('button', { name: 'Restore changes' }).click()
  await expect(intro(page)).toHaveValue('The introduction as the manager wrote it.')
  await expect(description(page)).toHaveValue('The description as the owner wrote it.')
  await save(page).click()
  await expect(toast(page, /^Page draft saved\./)).toBeVisible()
  expect(await drafted()).toEqual({ intro: 'The introduction as the manager wrote it.', description: 'The description as the owner wrote it.' })

  // Put back: the draft is discarded, and the shop never changed.
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await page.getByRole('dialog', { name: 'Discard changes?' }).getByRole('button', { name: 'Discard changes' }).click()
  await expect(toast(page, /^Page changes discarded\./)).toBeVisible()
  await expect(intro(page)).toHaveValue(was)
})

test('a form that is left once it is saved holds its fields until then, and nothing of a page just added is offered for the next one', async ({ page }) => {
  // Refused: the fields come back, with the focus in the one to correct.
  await signIn(page, 'manager', '/admin/products/the-pinstripe-shirt/details')
  const details = page.getByRole('form', { name: 'Product details' })
  const name = details.getByLabel('Name', { exact: true })
  let release = await holdSaves(page)
  try {
    await name.fill('')
    await details.getByRole('button', { name: 'Save changes' }).click()
    await expect(name).toBeDisabled()
    release()
    await expect(name).toBeEnabled()
    await expect(name).toBeFocused()
  } finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
  }

  const slug = `held-${Date.now()}`
  await page.goto('/admin/site/pages/new')
  const title = page.getByRole('textbox', { name: 'Title', exact: true })
  const address = page.getByLabel('Web address, after /help/')
  release = await holdSaves(page)
  try {
    await title.fill('Held while it is added')
    await address.fill(slug)
    await page.getByRole('button', { name: 'Save draft', exact: true }).click()
    await expect(page.locator('form[inert]')).toHaveCount(1)
    release()
    await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
    await expect(title).toHaveValue('Held while it is added')

    await page.goto('/admin/site/pages/new')
    // The address follows the title once the screen is ready, and it would have offered them by then.
    await title.fill('Another page')
    await expect(address).toHaveValue('another-page')
    await expect(page.getByText('You have unsaved changes on this screen.')).toHaveCount(0)
  } finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
    await db`delete from content_pages where href = ${`/help/${slug}`}`
  }
})

test('a field’s problem clears once the field is changed, and a refused fabric moves focus to the faulty field', async ({ page }) => {
  await signIn(page, 'manager', '/admin/size-guide')
  const chest = page.getByRole('textbox', { name: 'Shirt chest, all round, in centimetres, size M', exact: true })
  await expect(chest).toHaveValue(/^\d+$/)
  const stored = await chest.inputValue()
  const [before] = await db<{ version: number }[]>`select version from site_documents where key = 'size-charts'`
  await chest.fill('one hundred')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByText('Enter the shirt’s chest as a number.')).toBeVisible()
  await expect(chest).toBeFocused()
  await expect(chest).toHaveAttribute('aria-invalid', 'true')
  // Corrected: the problem goes at once, before any save, and the field keeps what was typed.
  await chest.fill(stored)
  await expect(chest).toHaveValue(stored)
  await expect(page.getByText('Enter the shirt’s chest as a number.')).toHaveCount(0)
  await expect(chest).not.toHaveAttribute('aria-invalid', 'true')
  const [after] = await db<{ version: number }[]>`select version from site_documents where key = 'size-charts'`
  expect(after!.version).toBe(before!.version)

  // The same on a screen whose rows can move (Menus and footer): a menu link's address holding a
  // fact is refused on Publish, and corrected, its problem goes before any save.
  await page.goto('/admin/site/menus')
  await expect(page.getByRole('heading', { level: 1, name: 'Menus and footer' })).toBeVisible()
  const address = await anotherAddress(page, page.getByRole('group', { name: 'Link 1' }).first())
  const [menus] = await db<{ version: number }[]>`select version from site_documents where key = 'settings.menus'`
  const was = '/men/new-in'
  await address.fill('/{{season}}')
  const save = page.getByRole('button', { name: 'Publish', exact: true })
  await save.click()
  // The field's own check says the same as the server when the field is left, so wait for the
  // server's answer (Publishing back to Publish) before correcting it.
  await expect(page.getByRole('button', { name: 'Publishing', exact: true })).toHaveCount(0)
  await expect(save).toBeVisible()
  const refusal = /“Season” cannot be part of an address/
  await expect(page.getByRole('alert').filter({ hasText: refusal }).first()).toBeVisible()
  await expect(address).toHaveAttribute('aria-invalid', 'true')
  await address.fill(was)
  await expect(address).toHaveValue(was)
  await expect(address).not.toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText(refusal)).toHaveCount(0)
  const [menusAfter] = await db<{ version: number }[]>`select version from site_documents where key = 'settings.menus'`
  expect(menusAfter!.version).toBe(menus!.version)

  // A fabric refused for its empty name: focus goes to Name, as on every other screen, and the
  // refusal is still announced.
  await page.goto('/admin/fabrics')
  await page.getByRole('link', { name: 'Denim', exact: true }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Denim' })).toBeVisible()
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(name).toBeFocused()
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('alert').first()).toBeVisible()
  await name.fill('Denim')
  await expect(name).not.toHaveAttribute('aria-invalid', 'true')
  const [denim] = await db<{ name: string }[]>`select name from fabrics where slug = 'denim'`
  expect(denim!.name).toBe('Denim')
})


test('a field corrected while its save is on its way gets no problem from the answer, and focus stays in it', async ({ page }) => {
  await signIn(page, 'manager', '/admin/site/menus')
  await expect(page.getByRole('heading', { level: 1, name: 'Menus and footer' })).toBeVisible()
  const address = await anotherAddress(page, page.getByRole('group', { name: 'Link 1' }).first())
  const [menus] = await db<{ version: number }[]>`select version from site_documents where key = 'settings.menus'`
  const was = '/men/new-in'
  // The save is held on its way until the field has been corrected.
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/admin/site/menus', async (route) => {
    if (route.request().method() === 'POST') await held
    await route.continue()
  })
  try {
    await address.fill('/{{season}}')
    const save = page.getByRole('button', { name: 'Publish', exact: true })
    await save.click()
    const saving = page.getByRole('button', { name: 'Publishing', exact: true })
    await expect(saving).toHaveAttribute('aria-disabled', 'true')
    await address.fill(was)
    await expect(address).not.toHaveAttribute('aria-invalid', 'true')
    release()
    // The answer refuses what was sent, which the field no longer holds: no problem comes back to it,
    // focus stays where the person is, and the line by the button says nothing was saved.
    await expect(saving).toHaveCount(0)
    await expect(save).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: 'Your changes have not been saved. Please try again.' })).toBeVisible()
    await expect(address).not.toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByText(/“Season” cannot be part of an address/)).toHaveCount(0)
    await expect(address).toBeFocused()
    await expect(address).toHaveValue(was)
  } finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
  }
  const [after] = await db<{ version: number }[]>`select version from site_documents where key = 'settings.menus'`
  expect(after!.version).toBe(menus!.version)
})

test('the field that a choice leads to is ready to type in once the window has closed, however long that takes', async ({ page }) => {
  await signIn(page, 'manager', '/admin/site/pages/new')
  const add = page.getByRole('button', { name: 'Add section', exact: true })
  await interactive(add)
  /** A section of this kind at the end of the page, open. */
  const added = async (kind: RegExp) => {
    await add.click()
    await page.getByRole('group', { name: 'Choose a section type' }).getByRole('button', { name: kind }).click()
    return page.locator('[data-section]').last()
  }
  // A computer busy with other things: the window is taken away without its having slid all the way.
  await page.addStyleTag({ content: 'dialog[data-state="closing"], dialog[data-state="closing"] * { animation-duration: 5s !important }' })
  const picture = await added(/^Photograph One /)
  await picture.getByRole('button', { name: 'Choose photograph' }).click()
  await page.getByRole('dialog', { name: 'Choose photograph' }).getByRole('button', { name: /hangers/i }).first().click()
  await expect(picture.getByRole('textbox', { name: 'Description' })).toBeFocused()

  const button = await added(/^Button /)
  await anotherAddress(page, button.getByRole('group', { name: 'Button', exact: true }))
  await page.keyboard.type('/help/returns#refunds')
  await expect(button.getByLabel('Link address', { exact: true })).toHaveValue('/help/returns#refunds')

  const words = (await added(/^Paragraph /)).getByLabel('Text', { exact: true })
  await words.fill('Written by ')
  await page.locator('[data-section]').last().getByRole('button', { name: 'Insert from Settings' }).click()
  await page.getByRole('dialog', { name: 'Insert from Settings' }).getByRole('button', { name: /^Store name/ }).click()
  await expect(words).toBeFocused()
  await page.keyboard.type(', with care.')
  await expect(words).toHaveValue('Written by {{name}}, with care.')
})

test('a page written with the keys: Enter saves the draft and opens nothing, and a mistake in a closed section is shown', async ({ page, context }, info) => {
  const slug = `keys-${info.project.name}`
  await signIn(page, 'manager', '/admin/site/pages/new')
  const main = page.getByRole('main')
  const title = main.getByLabel('Title', { exact: true })
  await interactive(title)
  await title.fill('How to care for a collar')
  await main.getByLabel('Web address, after /help/').fill(slug)
  const words = 'How to wash, dry and press the collar of a shirt, so that it keeps its shape and its colour from one summer to the next.'
  // Far from its limit the description is written in peace; near it, what is left is said once the typing pauses.
  const heard = await listenTo(page)
  const description = main.getByLabel('Description for search engines', { exact: true })
  await description.click()
  await page.keyboard.type(words, { delay: 5 })
  await page.waitForTimeout(1500)
  expect(heard.filter((spoken) => /character/.test(spoken))).toEqual([])
  await page.keyboard.type(' For cotton and for linen shirts.', { delay: 5 })
  await expect.poll(() => heard.filter((spoken) => /character/.test(spoken))).toHaveLength(1)
  expect(heard.filter((spoken) => /character/.test(spoken))[0]).toMatch(/^\d+ characters left$/)

  await main.locator('[data-section]').first().getByLabel('Text', { exact: true }).fill('Wash the collar with the shirt, at 30 degrees.')
  await main.getByRole('button', { name: 'Add section', exact: true }).click()
  await main.getByRole('group', { name: 'Choose a section type' }).getByRole('button', { name: /^Button/ }).click()
  await title.press('Enter')
  await expect(toast(page, `Page /help/${slug} added as a draft.`)).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
  expect(context.pages()).toHaveLength(1)

  // The section that has nothing in it yet, closed by hand: Publish opens it at the field it is about.
  const button = main.locator('[data-section]').nth(1)
  const opener = button.locator('button[aria-expanded]').first()
  await interactive(opener)
  if ((await opener.getAttribute('aria-expanded')) === 'false') await opener.click()
  await opener.click()
  await expect(opener).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(opener).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(() => button.evaluate((section) => section.contains(document.activeElement) && document.activeElement!.matches('[aria-invalid="true"]'))).toBe(true)

  const remove = page.getByRole('region', { name: /^Remove this page$|remove this page$/i })
  await remove.getByRole('button', { name: 'Remove page' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove page' }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages$/)
})

test('a screen opened again by Back shows what is saved, and saves what it shows', async ({ page }) => {
  await signIn(page, 'owner', '/admin/settings/status')
  const open = page.getByRole('radio', { name: /^Open/ })
  const paused = page.getByRole('radio', { name: /^Not taking orders/ })
  await interactive(paused)
  await expect(open).toBeChecked()
  await paused.evaluate((radio: HTMLInputElement) => radio.click())
  await expect(paused).toBeChecked()
  // Another website, or the payment provider's own: the browser keeps what the fields held, and puts it back.
  await page.goto('/track')
  await page.goBack()
  await expect(page).toHaveURL(/\/admin\/settings\/status$/)
  await interactive(open)
  await expect(open).toBeChecked()
  await expect(paused).not.toBeChecked()
})

test('whoever signs in next at the same computer is offered nothing of the words of the one before, nor shown their pages by Back', async ({ page }) => {
  const [faqs] = await db<{ id: number }[]>`select id from content_pages where href = '/help/faqs'`
  const path = `/admin/site/pages/${faqs!.id}`
  const intro = page.getByRole('textbox', { name: /^Introduction/ })
  const offer = page.getByText('You have unsaved changes on this screen.')
  await signIn(page, 'owner', path)
  const was = await intro.inputValue()
  await intro.fill('The introduction as the owner typed it.')
  await expect(page.getByText(/^Unsaved changes\./)).toBeVisible()
  await office(page).getByRole('link', { name: 'Journal', exact: true }).click()
  await page.getByRole('dialog', { name: 'Leave without saving?' }).getByRole('button', { name: 'Leave without saving' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Journal' })).toBeVisible()
  await office(page).getByRole('link', { name: 'Pages', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Pages' })).toBeVisible()

  // The owner's session ends by itself; whoever comes to the computer next finds the sign-in page.
  await db`delete from staff_sessions where staff_id = (select id from staff where email = ${EMAIL.owner})`
  await page.evaluate(() => void Object.assign(window, { before: true }))
  await page.locator(`main a[href="${path}"]`).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/admin\/sign-in\?next=/)
  await page.getByLabel('Email address').fill(EMAIL.manager)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await signedIn(page)
  await expect(page).toHaveURL(new RegExp(`${path}$`))
  await expect(intro).toHaveValue(was)
  await page.waitForLoadState('networkidle')
  await expect(offer).toHaveCount(0)
  // Another document: the pages the owner had opened are gone from it, and Back asks for each again.
  expect(await page.evaluate(() => 'before' in window)).toBe(false)
  const read = page.waitForResponse((answer) => new URL(answer.url()).pathname.startsWith('/admin/'))
  await page.goBack()
  await read
  await expect(page.getByText('Arjun Shah').first()).toBeAttached()

  // The owner's words are kept for the owner.
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  await signIn(page, 'owner', path)
  await expect(offer).toBeVisible()
  await page.getByRole('button', { name: 'Restore changes' }).click()
  await expect(intro).toHaveValue('The introduction as the owner typed it.')
  await intro.fill(was)
})

test('facts and links in the menus read in plain words beside the fields that hold them', async ({ page }) => {
  await signIn(page, 'manager', '/admin/site/menus')
  await expect(page.getByRole('heading', { level: 1, name: 'Menus and footer' })).toBeVisible()
  // An address written as a fact says what it is and where it goes now.
  const whatsapp = page.getByText('WhatsApp link address: https://wa.me/912269000418', { exact: true })
  await expect(whatsapp.first()).toBeAttached()
  // Words holding a fact read as the shop shows them.
  await expect(page.getByText('Shown as: About Stitchford', { exact: true })).toBeAttached()

  // Typed now, read at once.
  const newsletter = page.getByRole('textbox', { name: 'Newsletter text' })
  await newsletter.fill('A letter from {{name}} each month, with [our fabrics](/fabrics).')
  await expect(newsletter).toHaveAccessibleDescription(/Shown as: A letter from .+ each month, with our fabrics\./)
  await expect(newsletter).not.toHaveAccessibleDescription(/\{\{|\]\(/)
})

test('a screen an assistant can read but not change says so: the journal, the pages and the photographs', async ({ page }) => {
  await signIn(page, 'assistant', '/admin/site/journal')
  await expect(page.getByText('You can view the journal. Only managers and owners can edit it.', { exact: false })).toBeVisible()
  await page.goto('/admin/site/pages')
  await expect(page.getByText('You can view the pages. Only managers and owners can edit them.', { exact: false })).toBeVisible()
  await page.goto('/admin/site/photographs')
  await expect(page.getByText('You can view the photographs. Only managers and owners can edit them.', { exact: false })).toBeVisible()

  // A manager, who can, is not told so.
  await page.context().clearCookies()
  await signIn(page, 'manager', '/admin/site/journal')
  await expect(page.getByRole('heading', { level: 1, name: 'Journal' })).toBeVisible()
  await expect(page.getByText(/You can view the /)).toHaveCount(0)
  await page.goto('/admin/site/photographs')
  await expect(page.getByText(/You can view the /)).toHaveCount(0)
})

test('on a phone, filters and a product’s choices read in full, and the small controls are 44 px targets', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'Only a phone cuts the choices off and is used by touch.')
  await signIn(page, 'manager', '/admin/newsletter')
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
  expect(await choicesThatDoNotFit(page.getByLabel('Status', { exact: true }))).toEqual([])

  await page.goto('/admin/products/the-pinstripe-shirt/details')
  const details = page.getByRole('form', { name: 'Product details' })
  expect(await choicesThatDoNotFit(details.getByLabel('GST', { exact: true }))).toEqual([])
  expect(await choicesThatDoNotFit(details.getByLabel('Size system'))).toEqual([])
  // What the shorter choice leaves out is written under it: how the rate is decided, and where the rates are.
  await expect(details.getByLabel('GST', { exact: true })).toHaveAccessibleDescription(/^By the price of the item before tax\. The rates are set in Settings, Contact and legal\./)

  await page.goto('/admin/products/the-pinstripe-shirt')
  // The stock counts: a figure or two, reached from 18 px above or below and to the left.
  const counts = page.locator('a[href^="/admin/stock/"]')
  // The table streams in: wait until it is shown, not still held back in the page.
  await expect(counts.first()).toBeVisible()
  for (const count of await counts.all()) {
    for (const [dx, dy] of [[0, -18], [0, 18], [-15, 0]] as const) expect(await missedBy(count, dx, dy), `${await count.textContent()} ${dx},${dy}`).toBe('')
  }
  // The sections' text links (Update stock, Edit details) keep their look but are 44 px tall to a finger.
  for (const link of [page.getByRole('link', { name: 'Update stock' }), page.getByRole('link', { name: 'Edit details of the Pinstripe Shirt' })]) {
    await expect(link).toBeVisible()
    for (const [dx, dy] of [[0, -18], [0, 18]] as const) expect(await missedBy(link, dx, dy), `${await link.textContent()} ${dx},${dy}`).toBe('')
  }
  // Edit beside each photograph is as wide as the arrows (44 px) and as tall with its target.
  const edits = page.getByRole('button', { name: /^Edit photograph \d+$/ })
  await expect(edits.first()).toBeVisible()
  for (const edit of await edits.all()) {
    expect((await edit.boundingBox())!.width).toBeGreaterThanOrEqual(44)
    for (const [dx, dy] of [[0, -18], [0, 18], [-18, 0], [18, 0]] as const) expect(await missedBy(edit, dx, dy), `${await edit.textContent()} ${dx},${dy}`).toBe('')
  }
})
