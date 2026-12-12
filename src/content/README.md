# Written content

All customer-facing copy for the help, legal and house pages and the journal, and the store's own words on the home and collection pages, as typed data. There are no components or routes here. Pages render it using the shared UI. Another store replaces this folder's words; facts such as the name, contacts, policies and navigation come from `src/theme/store.ts`.

**These files are the store's starting content.** The office now manages the site's words
(src/server/site/README.md): a fresh database is loaded with what is here, and any value missing
or failing its checks falls back to it. Edit these files to reskin a store before its first
deployment; afterwards, use the office. Each file builds its words from a facts object `f`
(`helpPagesWith(f)`, `legalPagesWith(f)`, `housePagesWith(f)`, `journalStoriesWith(f)`,
`journalIndexWith(f)`, `campaignsWith(f)`, `atelierWith(f)`, `collectionWordsWith(f)`): with the
starting facts they are the exports below (`helpPages`, `contentPages`, `campaigns`…, unchanged),
and with token facts (`{{returnDays}}`) they are what is stored, so a policy changed in the office
still changes every page that states it. Write a policy as `f.returnDays`, never as its value; the
facts are listed in src/lib/site/facts.ts. `tests/unit/site-cfound.test.ts` proves the stored
content, resolved with the starting settings, is exactly these pages.

Copy follows `design/DESIGN.md` §12–13. `tests/unit/content.test.ts` checks the copy rules, links, photographs, reading times and size charts (and `tests/unit/copy-rules.test.ts` the lines in `campaign.ts` and `collections.ts`). Run it after any edit with `npx vitest run tests/unit/content.test.ts`.

## Files

| File | What it holds |
|---|---|
| `types.ts` | The block model (`Block`), `ContentPage`, `JournalStory` |
| `index.ts` | Import everything from here (`@/content`): `contentPages`, `getContentPage(href)`, `pagesInSection()`, `storiesForSide(side)` and the exports below |
| `legal.ts` | `legalPages`, `getLegalPage(slug)` |
| `help.ts` | `helpPages`, `getHelpPage(slug)`; re-exports `sizeCharts` |
| `size-charts.ts` | `sizeCharts` (women, men’s coats, men’s knitwear, gloves) and `toHalfInch`, for the size guide page and drawer without the help text |
| `about.ts` | `housePages`, `getHousePage(slug)`, `creditedPhotographs` |
| `journal.ts` | `journalStories` (newest first), `getStory(slug)`, `journalIndex` (title, description and intro for `/journal`) |
| `facts.ts` | Facts derived from `src/theme/store.ts` (`facts`) and stand-in policies not yet in the store config (`standIn`) |
| `campaign.ts` | The Women and Men home pages (`@/content/campaign`): each side's photograph, headline, paragraph, look, description for search engines and gifts (`campaigns`), the gifting band's words (`gifting`), the atelier band (`atelier`) and `photoCredit(src)` |
| `collections.ts` | The collection pages (`@/content/collections`): the introduction beside each heading, the description for search engines, the "shop the look" rows and the fittings tile |
| `text.ts` | `parseInline`, `plainText`, `linksIn`, `itemText`, `rowCells`, `blockStrings`, `wordCount`, `readingMinutes`, `readTimeLabel`, and the shop's state applied: `blocksFor(blocks, state)`, `pageFor(page, state)`, `storyFor(story, state)` |

## Routes

The routes no longer read these files: they read the pages and stories as published in the office
(`getPage`, `listPages`, `getStory`, `listStories`, `getDocument('journal.index')` from
`@/server/site`; the routes and the editors are listed in src/server/site/README.md, "Written pages
and the journal"). These are the pages loaded into a fresh database:

| Route | Starting content |
|---|---|
| `/legal/terms`, `/legal/privacy`, `/legal/cookies`, `/legal/accessibility`, `/legal/grievance` | `legalPagesWith(f)` |
| `/help/delivery`, `/help/returns`, `/help/size-guide`, `/help/contact`, `/help/faqs` | `helpPagesWith(f)` |
| `/about`, `/about/atelier`, `/about/careers`, `/services/fittings`, `/credits` | `housePagesWith(f)` |
| `/journal`, `/journal/[slug]` | `journalIndexWith(f)`, `journalStoriesWith(f)` |

**When the shop sells one side** (spec/SIDES.md §12). A section, a list point (`ListItem`), a table
row (`TableRow`) or a gallery's photograph may say when it shows (`shownWhen: ['both', 'women']`;
absent means always), and words may carry `oneSide` (`{ women?, men? }`) used instead while the shop
sells one side: a block's `text`, a page's `descriptionOneSide` and `introOneSide`, a figure's
`titleOneSide` and `captionOneSide`. `pageFor`, `storyFor` and `blocksFor` in `text.ts` give a page
or story as it reads in a state; with both sides open it reads exactly as written. The size guide,
privacy and cookie policies, About, Fittings and the journal carry the settings SIDES.md §12.4 lists.

Every page has `title` (the H1, and the document title before " | monocuff"), `description` (meta, at most 160 characters), an optional `intro` (standfirst), optional `updated` (legal pages: show "Last updated 26 October 2026" with `formatFullDate` from `@/lib/dates`) and optional `actions` (buttons after the intro: the first is the one filled button on the page).

## Rendering blocks

| Block | Render as |
|---|---|
| `p` | `<p>`. In a journal story the first paragraph takes the drop cap. |
| `h2` / `h3` | Headings with `id` as the anchor. Legal and help pages can list their `h2`s as "On this page". |
| `list` | `<ul>`, or `<ol>` when `ordered`. |
| `table` | `<table>` with `<caption>`; the first cell of each row is a `<th scope="row">`. Columns marked `numeric` are right-aligned in tabular figures (`.num`). Set tables in the interface face, because some cells hold amounts. |
| `note` | `Notice` with `tone="info"`. |
| `dl` | `<dl>` of term and description pairs (contact routes, company details). |
| `faq` | `Accordion`, all closed, plus FAQPage structured data built from `plainText()`. |
| `image` | `<figure>` with `next/image` and `staticImage(src)`. `title` is italic, followed by `caption`. `layout`: `full` (page width), `wide` (text grid) or `aside` (right-hand column beside the following paragraphs; stacks on phones). |
| `gallery` | Two figures side by side, each with its own caption; stacked on phones. |
| `quote` | Pull quote with the tailor's chalk bracket; `cite` below it. |
| `product` | The product card for that catalogue slug, with "Shop the Reading Coat" (full-scope link). |
| `sizeChart` | `{ chart: 'women' \| 'menCoats' \| 'menKnitwear' \| 'gloves'; unit?: 'cm' \| 'in' }`: the size chart as a table, drawn by `ContentPage` from the live size charts (Catalogue, Size guide; `getSizeCharts()`), exactly as the table was written here before. |

**Inline links.** Every text field can contain `[label](href)`, and nothing else is markup. Use `parseInline(text)` to get text and link runs. Render site paths (`isSitePath(href)`) with `<Link>`, and `https:`, `tel:` and `mailto:` links with `<a>` (`https:` links open in the same tab). Use `plainText(text)` wherever markup cannot go: meta tags, structured data, `aria-label`.

**Amounts.** Titles, headings, quotes and all journal text are set in Baskervville, which has no ₹, so they never carry an amount (the test enforces this). Amounts appear only in paragraphs, lists, tables, notes and `dl`s on help, legal and house pages, which are set in the interface face. They are already formatted with `formatINR`.

**Journal.** `readMinutes` is worked out from the text and photographs (`readingMinutes()`: 180 words a minute, plus 12 seconds for the first photograph and a second less for each one after). It gives the boards' 8, 6, 4 and 3-minute reads, and the test pins those values. Show it with `readTimeLabel()` ("8-minute read"). The byline is "Words by Meera Iyer. Photographs by cottonbro studio." Leave out the photographs line when `photographer` is not set. `side` is `'women'`, `'men'` or `'both'`; `theme` names the seasonal ground (DESIGN.md §4.5), which is internal and never shown. The home page's journal band is the first four of `journalStories` (newest first), which gives the Home board's four stories in its order; the test pins this. `teaser` is the card image when it differs from the hero. "Shop the story" lists `productSlugs` in order, and "Read next" is `readNext`.

**Changing a policy.** Edit `src/theme/store.ts`, not the copy. `facts.ts` derives the return window, the free-delivery amount and the delivery and cash-on-delivery fees, the express fee and cut-off (stated only while express is switched on), the UPI and cash-on-delivery limits, contact details and Grievance Officer from it, so every page that states a fact changes with it. Once the store is live these are Policies settings in the office (MONOCUFF.md §5).

## For the client to confirm

These are standard terms written so that the site reads as finished. Each one is a business or legal decision, and the client and their lawyer should confirm it before launch. None of this appears in customer-facing text.

**Stand-ins in `facts.ts` (`standIn`)**
- Returned items are checked within 2 working days, and refunds reach the customer within 5 to 7 working days of the item reaching us (from the ReturnRequest board). The Product board's delivery panel says "within 5 working days"; that line should be changed to match.
- Refunds by method, counted from the day the return reaches us: UPI and refunds paid to a UPI ID within 3 working days; cards, net banking and refunds paid to a bank account within 5 to 7 working days (`fastRefundWindow` and `refundWindow`). Confirm both with the payment gateway.
- Courier charges for a self-shipped return are reimbursed up to ₹500 when doorstep pickup is not available.
- Damage, faults or a wrong item must be reported within 48 hours of delivery.
- Manufacturing faults that appear within 12 months of delivery are repaired free, or replaced or refunded.
- Alterations are ready within seven working days and returned by courier free; a fitting takes about half an hour; video fittings are on WhatsApp and are not recorded.
- Couriers make 3 delivery attempts before a parcel returns to the atelier.
- Email replies within one working day; WhatsApp within the hour during opening times (from the boards); accessibility reports answered within 2 working days.
- Careers address: careers@monocuff.com.

- Pickup is offered on the next three working days, between 10 am and 6 pm.

**Terms of sale**
- The contract is made at dispatch; buyers must be 18 or over; quantity limits may apply.
- Orders can be changed or cancelled free until dispatch.
- Pricing errors: the customer may confirm at the correct price or cancel.
- Exchanges are for another size of the same item only; when the size is sold out, a refund is given instead. Sale items are returnable on the same terms.
- Standard delivery is free on orders of ₹999 or more (the goods after any discount) and ₹79 below; cash on delivery adds ₹49, on orders up to ₹3,000. Both fees include GST, taxed at the goods' rate (5% for shirts; DESIGN.md §16 asks the accountant to confirm). A return refunds what was paid for the items returned, not the delivery or cash on delivery fee, unless an item was faulty or incorrect; an order cancelled before dispatch is refunded in full, fees included (MONOCUFF.md §5).
- Gifts can be exchanged or credited, and refunds go to the payer.
- Repairs are charged at cost (materials and labour) for as long as the customer owns the piece. If we damage a piece during an alteration or repair, compensation is capped at the price paid.
- Liability limits, events outside our control, website content ownership.
- Governing law: India, with exclusive jurisdiction for the Mumbai courts, without limiting consumer commissions.
- Garment measurements may vary by up to 1 cm.
- GST at 5% on clothing up to ₹2,500 a piece and 18% above (rates from 22 September 2025, DESIGN.md §12).

**Privacy and cookies**
- The accessibility statement says new pages are checked with automated tests, a keyboard alone, screen readers on computers and phones, and at up to 400% zoom. Make sure those checks are actually done before launch, or change the sentence in `legal.ts`.
- Retention periods: an account is deleted after 3 years without a sign-in or order, with 48 hours' notice; invoices and payment records are kept 8 years; returns and repairs 3 years; fitting measurements 3 years after the last fitting; messages 2 years; security logs 1 year.
- Name the payment aggregator, email/SMS/WhatsApp providers and hosting provider if the lawyer wants them named. The policy says data may be stored outside India.
- Cookie lifetimes come from the code: the session cookie (`store.storageKeys.session`, `monocuff_session`) 90 days (`src/server/session.ts`), the side cookie (`store.storageKeys.side`, `monocuff_side`) 1 year (`src/app/actions/subscriptions.ts`). The cookie page takes their names from `src/theme/store.ts`. Update `legal.ts` if either changes or analytics are added; analytics also need a consent control on the cookie page.
- WhatsApp updates and the newsletter are consent-based (opt-in, never pre-ticked).

**House and journal**
- The atelier's opening hours (taken to be the same as client services, closed on Sundays) and that visitors are welcome without an appointment.
- The making story: the Guimarães workshop since 2014, card patterns, a final check by someone who did not sew the coat, rolls with flaws returned to the mill, horn buttons from one batch. Rui Fernandes, head cutter, is a stand-in name from the Journal board.
- Sleeves can be lengthened by up to 2 cm where there is turn-up at the cuff ("What happens at a fitting").
- Dispatch from the Mumbai atelier, packed in tissue in a monocuff box.
- Delivery times by zone come from `store.delivery.standardDays` (3, 3, 5 and 7 working days). The Product board says "2 to 4 working days to most PIN codes" and "Arrives in 3 to 5 working days"; choose one promise and set it in `store.ts`.
- Credits: photographs other than cottonbro studio's come from Pexels contributors whose names are not recorded in `src/data/images.json`; they are credited as "Pexels" with a link to each photograph. The Irish linen swatch has no Pexels id in `images.json`, so its row has no link; record the id (or replace the photograph). A photograph served at two paths (the double-faced wool close-up is also the Ink Coat's fabric view) is credited once. All photography is a stand-in to be replaced (DESIGN.md §14).
- The women's body measurements come from the Size Guide board; men's coat EU sizes are chest + 10 (40 = 50); men's knitwear chest ranges and glove sizes are standard. Confirm them against the client's own blocks.

## Differences from the boards

- Size guide, garment length (B) is "from the centre back of the collar to the hem", as on the Size Guide board. The catalogue's measurement label says "Length from the shoulder" (`src/server/data/catalogue.ts`), so one of the two should change.
- The grievance page links to e-Jagriti (e-jagriti.gov.in), the consumer commissions' current filing portal, which replaced e-Daakhil.
