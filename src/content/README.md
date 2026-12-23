# Written content

All customer-facing copy for the help, legal and house pages and the journal, and the store's own words on the home and collection pages, as typed data. There are no components or routes here. Pages render it using the shared UI. Another store replaces this folder's words; facts such as the name, contacts, policies and navigation come from `src/theme/store.ts`.

**These files are the store's starting content.** The office now manages the site's words
(src/server/site/README.md): a fresh database is loaded with what is here, and any part missing
or failing its checks falls back to it. Edit these files to reskin a store before its first
deployment; afterwards, use the office. A correction made here reaches a live shop with its next
deployment wherever nobody has saved that part in the office (src/server/site/follow.ts). Each file builds its words from a facts object `f`
(`helpPagesWith(f)`, `legalPagesWith(f)`, `housePagesWith(f)`, `journalIndexWith(f)`,
`servicesWith(f)`, `collectionWordsWith(f)`; the journal's stories hold no fact
now, so `buildJournalStories()` takes none): with the
starting facts they are the exports below (`helpPages`, `contentPages`, `campaigns`…, unchanged),
and with token facts (`{{returnDays}}`) they are what is stored, so a policy changed in the office
still changes every page that states it. Write a policy as `f.returnDays`, never as its value; the
facts are listed in src/lib/site/facts.ts. `tests/unit/site-cfound.test.ts` proves the stored
content, resolved with the starting settings, is exactly these pages.

Copy follows `design/brand/voice.md` (the standard, the preferred terms, the lengths and the approved lines) and `design/DESIGN.md` §12–13 (the glossary and the formats). Words for the whole range say "item", never "shirt", so they stay true for everything the shop sells. `tests/unit/content.test.ts` checks the copy rules, links, photographs, reading times and size charts (and `tests/unit/copy-rules.test.ts` the lines in `campaign.ts`, `collections.ts` and `messages.ts`). Run it after any edit with `npx vitest run tests/unit/content.test.ts`. `tests/unit/starting-words.test.ts` is the guard on every customer word a test reaches without a database: everything here with its facts filled in, `src/theme/store.ts` and every starting setting, the catalogue and the messages; it refuses exclamation marks, "complimentary", the services Stitchford does not offer, hype words and the old shop's names, with the rules in `tests/voice.ts`. `tests/e2e/voice.spec.ts` applies every rule there to the rendered pages, and so also refuses contractions, "cloth" and remarks a professional shop does not make ("nothing else", "just now").

## Files

| File | What it holds |
|---|---|
| `types.ts` | The block model (`Block`), `ContentPage`, `JournalStory` |
| `index.ts` | Import everything from here (`@/content`): `contentPages`, `getContentPage(href)`, `pagesInSection()`, `storiesForSide(side)` and the exports below |
| `legal.ts` | `legalPages`, `getLegalPage(slug)` |
| `help.ts` | `helpPages`, `getHelpPage(slug)`; re-exports `sizeCharts` |
| `size-charts.ts` | `sizeCharts` (`shirts` and `tShirts`: S to 3XL, each with the chest in inches it is named for) and `toHalfInch`, for the size guide page and drawer without the help text |
| `about.ts` | `housePages` (About, the company page, and Credits), `getHousePage(slug)`, `creditedPhotographs` |
| `journal.ts` | `journalStories`: three shirt guides, newest first (how a shirt should fit; caring for cotton and linen; Oxford, poplin or linen), `getStory(slug)`, `journalIndex` (title, description and intro for `/journal`) |
| `facts.ts` | Facts derived from `src/theme/store.ts` (`facts`) and stand-in policies not yet in the store config (`standIn`) |
| `campaign.ts` | The home page (`@/content/campaign`), in the order of the brand's mocks: the picture beside the headline, the neck label, the headline, paragraph, links and look, the photograph beside Shop by category and the fabric story's fabric (`campaigns`; the women's is a dormant copy), the making band's three facts (`MAKING_BAND`), Shop with confidence (`services`: delivery, returns and help with size) and `photoCredit(src)`. No gifting band, no gifts and no atelier band: Stitchford has none (STITCHFORD.md §8) |
| `collections.ts` | The collection pages (`@/content/collections`): the introduction beside each heading (every shirt type, New in and the Sale), the description for search engines, the "shop the look" row and the words of an empty collection (no fittings tile: Stitchford offers no fittings) |
| `messages.ts` | The starting words of every email, SMS and WhatsApp message (`MESSAGE_WORDS`) and what every email ends with (`MESSAGE_ENDS`), with details such as `{{orderNumber}}`. Not stored: the office keeps only what the owner changes (src/server/site/README.md, "The words of the messages") |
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
| `/about`, `/credits` | `housePagesWith(f)` (no atelier, careers or fittings page: their old addresses answer 404, STITCHFORD.md §8) |
| `/journal`, `/journal/[slug]` | `journalIndexWith(f)`, `buildJournalStories()` |

**When the shop sells one side** (spec/SIDES.md §12). A section, a list point (`ListItem`), a table
row (`TableRow`) or a gallery's photograph may say when it shows (`shownWhen: ['both', 'women']`;
absent means always), and words may carry `oneSide` (`{ women?, men? }`) used instead while the shop
sells one side: a block's `text`, a page's `descriptionOneSide` and `introOneSide`, a figure's
`titleOneSide` and `captionOneSide`. `pageFor`, `storyFor` and `blocksFor` in `text.ts` give a page
or story as it reads in a state; with both sides open it reads exactly as written. The size guide,
privacy and cookie policies, About and the journal carry the settings SIDES.md §12.4 lists.

**While a way to pay is off** (Settings, Policies). A section, point, row or question about one way to pay says
so (`offered: 'upi' | 'card' | 'netbanking' | 'cod'`) and shows only while it is offered; a sentence that
lists them all uses `f.paymentMethods` ("You can pay by …"), and the cards accepted are `f.cardsListed`, which
follows the footer's payment methods. What concerns orders already placed (refunds for
cash on delivery) carries no condition. `offered` works in the same way for `'exchanges'`, `'returnFee'` (while a
return has a fee), `'returnLimits'` (while an item in the shop cannot be returned, or only exchanged), `'pickup'`
(while returns are collected by doorstep pickup), `'customerSends'` (while customers send their returns),
`'packing'` (while Settings, Policies has packing instructions) and `'reviews'` (while the shop shows ratings and
reviews: the terms' section about them; the privacy policy always speaks of them, as the office keeps those written).

**Returns.** Never write "free returns" or "returns and exchanges" by hand: `f.returnsPromise`, `f.returnsPhrase`,
`f.returnsAndExchanges`, `f.returnPolicy`, `f.saleReturns`, `f.limitedReturns` (what is said of the items sold on
other terms) and `f.doorstepPickup` follow the fee, the days, whether exchanges are offered and how items are returned. ", with doorstep pickup" may be written by hand after them:
while customers send their returns, the shop leaves it out, as it leaves out any other sentence about doorstep pickup
(src/lib/site/pickup.ts). What a customer pays the courier, and what is reimbursed, is `f.courierCharge`.
Where a refund is made is `f.refundPlace` ("your original payment method"; "a UPI ID or bank account in your name" while
cash on delivery is the only way to pay). How soon it arrives is `f.refundTimes` ("within 3 working days for UPI and
within 5 to 7 working days for cards and net banking"; "for bank accounts" in their place with cash alone; one time while
both are the same) and, for cash on delivery, `f.codRefundTimes`.

Every page has `title` (the H1, and the document title before " | Stitchford"), `description` (meta, at most 160 characters), an optional `intro` (standfirst), optional `updated` (legal pages: show "Last updated 18 December 2026" with `formatFullDate` from `@/lib/dates`) and optional `actions` (buttons after the intro: the first is the one filled button on the page).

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
| `image` | `<figure>` with `next/image` and `staticImage(src)` (a technical drawing, an SVG, is served as it is). `title` is italic, followed by `caption`, and a generated stand-in's caption ends "Image for illustration purposes only." (`figureCaption`). `layout`: `full` (page width), `wide` (text grid) or `aside` (right-hand column beside the following paragraphs; stacks on phones). |
| `gallery` | Two figures side by side, each with its own caption; stacked on phones. |
| `quote` | Pull quote with a row of stitches down its side; `cite` below it. |
| `product` | The product card for that catalogue slug, with "Shop the Oxford Shirt" (full-scope link). |
| `sizeChart` | `{ chart: 'shirts'; unit?: 'cm' \| 'in' }`: the shirt chart as a table, drawn by `ContentPage` from the live size charts (Catalogue, Size guide; `getSizeCharts()`). |

**Inline links.** Every text field can contain `[label](href)`, `**bold**` and `_italic_`, and nothing else is markup. An address has no spaces, and round brackets only in pairs: `linkWritten(label, href)` writes any address so. Use `parseInline(text)` to get text and link runs. Render site paths (`isSitePath(href)`) with `<Link>`, and `https:`, `tel:` and `mailto:` links with `<a>` (`https:` links open in the same tab). Use `plainText(text)` wherever markup cannot go: meta tags, structured data, `aria-label`. A line break in a text is one on the page (`<Typeset>`), so the starting texts hold none.

**Amounts.** Titles, headings, quotes and all journal text are set in the house face (Albert Sans), where amounts never go (DESIGN.md §5.2; the test enforces this). Amounts appear only in paragraphs, lists, tables, notes and `dl`s on help, legal and house pages, which are set in the interface face. They are already formatted with `formatINR`.

**Journal.** Three shirt guides (STITCHFORD.md §8), each 600 to 1,000 words under headings: how a shirt should fit (kind Fit), caring for cotton and linen (Care), and Oxford, poplin or linen (Fabric), in that order, newest first; each links the next, and the test pins the order, the kinds and the words. What they say about the fabrics and the cut is the catalogue's (src/server/data/catalogue.ts), and the care advice follows the care label (nothing it rules out: no bleach, no tumble dryer, no dry cleaning, nothing above 30 °C). `readMinutes` is worked out from the text and pictures (`readingMinutes()`: 180 words a minute, plus 12 seconds for the first picture and a second less for each one after); each guide is a 5-minute read. Show it with `readTimeLabel()` ("5-minute read"). The byline is "Written by Meera Iyer." (a stand-in), with "Photographs by …" only when `photographer` is set; the guides' photographs are credited in their captions, so none is. A caption is a label of what the picture shows (design/brand/voice.md). `side` is `'women'`, `'men'` or `'both'`; `theme` names the seasonal ground (DESIGN.md §4.5), internal and never shown, and the guides have none. The home page's journal band is the newest four of `journalStories` unless stories are chosen. "Shop the story" lists `productSlugs` in order, every shirt a guide names is linked, and "Read next" is `readNext`.

**Changing a policy.** Edit `src/theme/store.ts`, not the copy. The facts derive the return window, the free-delivery amount and the delivery and cash on delivery fees (with `{{deliveryCharges}}`, `{{freeDeliveryPromise}}` and `{{cashOnDelivery}}` wording the rules so they read right at ₹0), the express fee and cut-off (stated only while express is switched on), the UPI and cash on delivery limits, contact details and Grievance Officer from it, so every page that states a fact changes with it. Once the store is live these are Policies settings in the office (STITCHFORD.md §5).

## For the client to confirm

These are standard terms written so that the site reads as finished. Each one is a business or legal decision, and the client and their lawyer should confirm it before launch (STITCHFORD.md §11: the legal pages need the owner's lawyer). None of this appears in customer-facing text.

**Stand-ins in `facts.ts` (`standIn`)**
- Returned items are checked within 2 working days, and refunds reach the customer within 5 to 7 working days, counted from the day we receive the item (from the ReturnRequest board).
- Refunds by payment method, counted from the day we receive the item: UPI and refunds paid to a UPI ID within 3 working days; cards, net banking and refunds paid to a bank account within 5 to 7 working days (`fastRefundWindow` and `refundWindow`). Confirm both with the payment gateway.
- Courier charges for a return the customer sends are reimbursed up to ₹500, and in full when the fault is ours; the return goes to the address for parcels and returns, which is the registered office until another is entered in Settings, Contact and legal ({{returnAddress}}).
- Damaged, faulty or incorrect items must be reported within 48 hours of delivery.
- Manufacturing defects that appear within 12 months of delivery are replaced or refunded (Stitchford repairs nothing, STITCHFORD.md §8).
- The courier attempts delivery 3 times before the parcel is returned to us.
- Email replies within one working day; WhatsApp replies within one hour during opening hours; accessibility reports answered within 2 working days.
- Pickup is offered on three working days starting with the next one (`{{pickupDates}}`, from Settings, Policies), between 10 am and 6 pm. Items are packed as `{{packing}}` says, also from Settings, Policies.

**Terms of sale**
- The contract is made at dispatch; buyers must be 18 or over; quantity limits may apply.
- Orders can be cancelled free of charge until they are dispatched, and are refunded in full, through customer care, or by the customer online until they are packed while Settings, Policies allows it (the `howToCancel` fact); no cancellation fee, and none when we cancel. Changing a size or colour is done by cancelling and ordering again, or a size by an exchange once the item arrives.
- An order delivered later than the date given, for a reason within our control, can be returned for a full refund, including any delivery charge (Consumer Protection (E-Commerce) Rules 2020, rule 7(4)). The return page offers "Delivery arrived late" on every order, a reason marked Our fault: staff refund the fees with the return.
- Pricing errors: the customer may confirm at the correct price or cancel.
- Exchanges are for another size of the same item only; when the size is sold out, a refund is given instead. Sale items start on the same terms, and a faulty, incorrect or late item can always be returned free of charge (Settings, Policies).
- Standard delivery is free on orders of ₹999 or more (the goods after any discount) and ₹79 below; cash on delivery is offered on orders up to ₹3,000 for a fee of ₹49. Both fees include GST, taxed at the goods' rate (5% for shirts; DESIGN.md §17 asks the accountant to confirm). A return refunds what was paid for the items returned, not the delivery or cash on delivery fee, unless the item was faulty, not as described or not what was ordered; an order cancelled before it is dispatched is refunded in full, fees included (STITCHFORD.md §5). Refunds are made to the original payment method, not as store credit.
- The payment partner is not named: no gateway is connected yet (STITCHFORD.md §10). The E-Commerce Rules ask for its name and contact details once it is.
- A gift can be exchanged for another size, and its refund goes to the payer.
- Liability limits, events outside our control, website content ownership.
- Governing law: India, with exclusive jurisdiction for the Mumbai courts (from the stand-in registered office), without limiting consumer commissions.
- Garment measurements may vary by up to 1 cm.
- GST on clothing is a fact, `{{clothingGst}}`, from Settings, Contact and legal: 5% up to ₹2,500 a piece and 18% above to start (rates from 22 September 2025, DESIGN.md §12), with the next change once the owner has entered it.

**Privacy and cookies**
- The accessibility statement says new pages are checked with automated accessibility tests, with a keyboard alone, on small screens and at high zoom (the browser tests do these). Add screen reader checks before saying so.
- Retention periods: an account is deleted after 3 years without a sign-in or order (Settings, Policies), with 48 hours' notice; invoices and payment records are kept 8 years; returns and exchanges 3 years, and complaints 3 years after the answer; messages 2 years; security logs 1 year (the Digital Personal Data Protection Rules 2025 ask for at least one). The last four are `KEPT_YEARS` in `src/lib/retention.ts`: the policy's words are made from them and the scheduled job deletes by them (`src/server/old-data.ts`), so change them there, and with them any period changed on the page in the office.
- Name the payment aggregator, email, SMS and WhatsApp providers and hosting provider if the lawyer wants them named. The policy says data may be stored outside India.
- Cookie lifetimes come from the code: the session cookie (`store.storageKeys.session`, `stitchford_session`) 90 days (`src/server/session.ts`). The PIN code last checked, or entered for delivery at checkout, is kept in the browser's own storage (`store.storageKeys.pin`, `stitchford_pin`, src/ui/PinCheck/remembered.ts). The side cookie is never set while the shop sells men only. Update `legal.ts` if any changes or analytics are added; analytics also need a consent control on the cookie page.
- WhatsApp updates and the newsletter are consent-based (opt-in, never pre-ticked). An address that has unsubscribed from the newsletter joins again only when its owner asks (STITCHFORD.md §13.7).

**House, home and journal**
- About names no city of making, no workshop and no founders: none is known (DESIGN.md §16). It quotes no prices: they are on the products.
- The three facts under "Why choose Stitchford" (the store name detail, so the title follows the name) are true of the whole starting catalogue (cotton and linen, one size chart, made in India). The green thread on the clothes is not mentioned until production does it (STITCHFORD.md §2.6).
- The journal's fabric guide repeats the catalogue's weights (140, 110 and 150 g per square metre) and the blend of 55% linen and 45% cotton; change it with the catalogue.
- Delivery times by zone come from `store.delivery.standardDays` (3, 3, 5 and 7 working days).
- Pictures: About's "Our range" and each journal guide open with an editorial photograph of shirts or shirt fabric (`public/images/editorial`, graded by `scripts/images/grade.mjs`); /credits lists every photograph from `src/data/images.json` with its photographer, the page it came from and its licence, and each photograph's caption ends with its photographer's name. The home page opens with a photograph of a person in a green shirt (Thirdman, Pexels), and the help page's How to measure shows the shirt with the tape across A, a drawing in `src/lib/drawings` written to `public/images/drawings` by `scripts/drawings/write.ts`. tests/unit/starting-images.test.ts checks every picture the starting content shows.

## Differences from the boards

- The grievance page links to e-Jagriti (e-jagriti.gov.in), the consumer commissions' current filing portal, which replaced e-Daakhil.
- The home page follows the brand's mocks (design/brand/mock-desktop.png, mock-phone.png) rather than the Home board: the picture beside the headline with New in under the words, then Shop by category, the fabric story, the making band, Shop with confidence and the journal.
