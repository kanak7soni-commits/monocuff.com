// Screenshot a page of the running site at phone and desktop widths.
// Usage: node scripts/dev/shot.mjs <url> <out-prefix> [widths=390,1440] [--full]
// Writes <out-prefix>-<width>.png. Uses the Chromium that ships with this environment.
import { chromium } from 'playwright'

const [url, prefix, widthsArg = '390,1440', ...flags] = process.argv.slice(2)
if (!url || !prefix) {
  console.error('Usage: node scripts/dev/shot.mjs <url> <out-prefix> [widths] [--full]')
  process.exit(1)
}
const full = flags.includes('--full')
const browser = await chromium.launch()
for (const width of widthsArg.split(',').map(Number)) {
  const page = await browser.newPage({ viewport: { width, height: width < 768 ? 844 : 900 }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  const out = `${prefix}-${width}.png`
  await page.screenshot({ path: out, fullPage: full })
  console.log(out, errors.length ? `console errors: ${errors.join(' | ').slice(0, 500)}` : 'no console errors')
  await page.close()
}
await browser.close()
