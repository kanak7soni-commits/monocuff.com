# The site's content: how the shop reads it and the office changes it

Everything customers read that is not the catalogue (store settings, menus and footer, the
announcement, the home pages, the collection words, the written pages, the journal, the size charts,
the appearance, which sides are open) lives in the database and is edited in the office (CONTENT.md).
`src/theme/store.ts`, `src/content/*` and `tokens.css` are the **starting content**: what an empty
database is loaded with, and the fallback for any value that is missing or fails its checks. This
page is the contract for changing any of it. Read CLAUDE.md, src/server/admin/README.md and
src/ui/README.md ("Site editors") first.

## Where the code is

| What | Where |
|---|---|
| Schemas, types, limits, facts, copy checks, contrast, version wording (pure, unit tested) | `src/lib/site/*` |
| The documents table: every document key, its label, what it changes, schema, drafts, permission, office screen | `src/lib/site/documents.ts` (`DOCUMENTS`) |
| The shop's cached reads | `src/server/site/index.ts` (`@/server/site`) |
| Stored values checked against their schemas, uncached (proxy lists, office) | `src/server/site/stored.ts` |
| The stored rows as they stand now, a due draft read as published; how long a cached read lasts | `src/server/site/rows.ts` (`contentLife`) |
| Unfinished drafts, and publishing at a set time (pure, unit tested) | `src/lib/site/drafts.ts`, `src/lib/site/schedule.ts` |
| Every address the shop answers now, for the links the owner wrote | `src/server/open-addresses.ts` (`openAddresses`), `leadsSomewhere` in `src/lib/site/links.ts` |
| Old addresses that send visitors on (table `old_addresses`; Site, Old addresses) | `src/server/old-addresses.ts`, `src/lib/site/addresses.ts` (`addressesLeading`, `withAddressesMoved`); src/proxy.ts answers them with a 308 only where it would answer 404, and browsers ask for it again each time (`no-cache`), so an address can be changed back |
| The starting content, built from src/theme and src/content with token facts | `src/server/site/starting-content.ts` |
| Loading it (seed, deployments) | `src/server/site/load.ts` (`loadStartingContent`) |
| The office's engine (drafts, publish, versions, conflicts, restore, audit, invalidation) | `src/server/admin/site/*` |
| Server Actions | `src/app/actions/admin/site/*` (one file per area; `shared.ts` holds the helpers) |
| Office screens | `src/app/(admin)/admin/(office)/site/*`, `/settings/*`, `/categories`, `/fabrics`, `/size-guide`, `/newsletter`; `_shell/SiteScreen.tsx` |
| Staff-only previews of drafts | `src/app/(admin)/admin/(preview)/preview/*` with `PreviewFrame` |
| Editor components | `src/ui/admin/{RepeatList,LinkField,LinkedFrom,FactsMenu,PhotoPicker,ProductPicker,VersionHistory,DraftBar,ToFinish,CopyNotes,PreviewFrame}` |
| The shop's rules from the settings (delivery, payment limits, the seller's GST state) | `src/lib/shop-rules.ts` (`shopRules(settings)`, `ShopRules`) |
| The settings screens' forms, both ways, and which facts follow a setting | `src/lib/site/settings-forms.ts`, `src/lib/site/setting-facts.ts` |
| The settings screens' shared form | `src/app/(admin)/admin/(office)/settings/_form/*` (`SettingsForm`, `loadSettingsScreen`) |
| The logo, the icon and the picture for shared links | `src/server/admin/site/brand-files.ts` checks and stores an uploaded logo (kept a PNG or WebP; only empty margins are cut, and what the file tells of its making, such as a place, is left out; refused when it is more than ten times as wide as it is tall; a note when it is hard to see on its background) or icon (five PNG sizes); `share-picture.ts` cuts the chosen photograph to 1200 × 630 as Store details is saved. The shop reads them from `settings.store`: `Wordmark`, `siteIcons` and `webManifest` (src/lib/metadata.ts), /favicon.ico (src/app/favicon.ico, which answers with the store's icon or the drawn one), `storeShareImage`, `organizationNode` |
| What a menu link does, and where | `src/lib/site/menus.ts`: `linksOn(links, 'computer' \| 'phone')`, `menusOnShop`; `src/lib/site/announcement.ts`: which announcement is due today, when that changes, and the sentence of what comes next; `src/lib/wordmark.ts`: the size a text wordmark fits its header at |
| The store's name, wordmark, logo, customer care's telephone and the standard wording for Client Components | `src/ui/Brand` (`BrandProvider` in the root layout, `useBrand`, `useClientServices`, `useWording`) |

## Data (src/server/db/schema.ts, migration drizzle/0005_site_content.sql)

- `site_documents` (key, published, draft, version, updated_at/by, published_at/by): one row per
  `DOCUMENTS` key. Settings and lists keep `draft` null (they publish on save). One more row,
  `page-dates`, holds days kept for the written pages (see "Last updated" under Written pages).
- `scheduled_at` and `scheduled_by` on `site_documents`, `content_pages` and `journal_stories`
  (migration 0028): when the draft is published by itself, and who set it (see Publishing at a set time).
- `content_pages` (href unique, section `help | legal | house | offers`, slug, fixed, sort, published, draft,
  status `draft | published`, version, created/updated/published at and by). The fixed pages
  (`FIXED_PAGES`, those the shop's own code links to: /about, /credits, the Terms, the Privacy
  policy, Delivery, Returns, Contact and the size guide) can be edited, never removed or moved,
  nor unpublished but for About and Credits (`mayUnpublish`); the list counts by address (`isFixedPage`), whatever an older row's `fixed` says. The gift cards page went
  with gift cards (STITCHFORD.md §5): migration 0010 removes a stored copy of it. The fittings page
  (/services/fittings, once a fixed page), /about/atelier, /about/careers and the story "What happens
  at a fitting" went with what they offered (§8): migration 0012 removes stored copies of them and
  their versions, every menu and footer link to them and the menus' services column, and renames
  the footer's Client services column Customer care. An old address of any of them answers 404.
- `journal_stories` (slug unique, published, draft, status, version, story_date for ordering, …).
- `content_revisions` (kind `document | page | story`, ref = key or id, version, snapshot, state,
  staff_id, created_at, note): every version saved, newest last. Index `(kind, ref, created_at)`.
- `media` (key, url, width, height, bytes, name, alt, credit, uploaded_by, timestamps): uploaded
  photographs. Built-in photographs are `src/data/images.json` (read only). A built-in picture
  credited to the store itself (the generated flat-lays and swatches, not the SVG drawings) is an
  illustration (`isIllustration`, src/lib/images.ts): the shop ends its caption "Image for
  illustration purposes only." (STITCHFORD.md §2.7) under the home's hero and category photograph, a
  collection's look row and each colour's first frame on a product page. A built-in photograph
  (scripts/images/grade.mjs records its photographer, source page, licence and alt text) ends its
  caption "Photograph by …" instead (`photoCredit`), and the library offers its alt text to start
  from. The words are added when the page is drawn, not stored, so they go as soon as a photograph is
  uploaded in its place. The library offers the built-in photographs and the shop's own drawings
  (/images/drawings: the home page's cuff, the shirt with the tape), never a product's technical
  drawing or the stand-in for a product without a photograph. The products' own photographs are
  listed apart (`kind: 'product'`, Product photographs in the picker) and changed on the product.
  A photograph in a page or story keeps the point its frame is cropped to (`position` of a `Figure`).
- `categories.hidden` (boolean, default false): a category hidden from the shop (Catalogue, Categories).

Every value read is checked by its zod schema. Where one fails, only the part that fails gives way
(`readByPart`, src/lib/site/read-by-part.ts): a part with a name reads as in the starting content, an entry
or a section goes, and a text that is only too long is shown whole. It is logged once per process
(`checked()` in stored.ts), so the shop never breaks on bad data, and the editor opens with the words as
they were written (`asWritten`). Before the starting content is loaded (no row in `content_pages`), pages
and stories are the starting ones.

**WhatsApp** is offered or not in Settings, Contact and legal (`contact.whatsapp`: `on`, and its own
number, empty for the telephone's). Components read `derivedSettings(settings).whatsappHref`, which is
null while it is not offered, or ask `offersWhatsapp(settings)`; they then offer a call, or nothing.
Stored words lose WhatsApp when they are read (`wordsOnShop(value, settings)` in facts.ts, which fills
in the facts and applies src/lib/site/whatsapp.ts): the list of ways to reach the shop closes up, a
chat inside a sentence becomes a call, any other sentence, link, row, question or social page about it
goes, and so does a section, a page or a story with a title about it (the walk both share is
src/lib/site/left-out.ts). Words that may go blank this way
take what frames them with them: `linkShown` (src/lib/site/home.ts) draws a link only with its words,
and `getAnnouncement()` gives no bar without its text. The stored words never change, so they come back
whole when it is offered again; the office's previews show the same. Order updates go by SMS whatever was chosen, and the choice is not offered or taken.

**Doorstep pickup** is offered or not in Settings, Policies (`policies.returnsBy`, "How items are returned":
`pickup`, or `customer` when the customer sends the parcel). Every phrase in the code comes from
src/lib/return-terms.ts, which then promises "returns within 15 days" and never "free returns", as the customer
pays the courier first; `courierChargeSentence` and `courierChargePolicy` say what is repaid
(`promises.selfShipCap`, nothing when left blank; all of it when the fault is ours). Stored words lose
the pickup as they lose WhatsApp (`wordsOnShop`, src/lib/site/pickup.ts): ", with doorstep pickup" goes from its
sentence, and any other sentence about it goes whole. Sections that say more are marked: `offered`
`'pickup'` or `'customerSends'`.

The first pickup day (`policies.firstPickupDay`, working days after the request) moves the three days offered
on the return form and the day staff start with (`pickupDates`, `staffPickupDates`, src/server/returns.ts); the
pages say it by the fact `{{pickupDates}}`. The packing instructions (`policies.packing`, may be blank) are the
fact `{{packing}}`: the help page, the return form and the return-booked message show the same words, read
through `packingFor` (src/lib/return-terms.ts), which leaves out the courier's label while customers send
their parcels. The section on the help page is marked `offered: 'packing'` and goes while they are blank.

## The shop's reads (`@/server/site`), all `'use cache'` with tags

| Function | Returns | Tags |
|---|---|---|
| `getSettings()` | `SiteSettings` (store, contact, policies, delivery, announcement, menus, appearance, sides), facts in the announcement, the menus and the store's search words filled in, the hidden menu links and those to an address that does not answer left out (`menusLeading`, `announcementLeading`), WhatsApp and doorstep pickup left out while they are not offered | `site:settings`, `site:pages`, `site:stories`, `site:categories`, `catalog` |
| `getFacts()` | `FactValues`: every fact's value from the live settings | `site:settings` |
| `getShopRules()` | `ShopRules`: what the sums and promises follow (`shopRules(await getSettings())`) | `site:settings` |
| `getDocument(key)` | the published document, facts filled in (`getDocument('home.men')`) | `site:doc:<key>`, `site:settings` |
| `getSizeCharts()` | the size charts | `site:doc:size-charts`, `site:settings` |
| `getPage(href)`, `listPages(section?)` | `ContentPage` (the src/content shape), facts filled in, shown as the shop sells now (`pageFor`: parts whose "Show this when the shop sells" leaves the state out are left out, one-side wording replaces the words) | `site:pages`, `site:page:<href>`, `site:settings` |
| `getStory(slug)`, `listStories()` | `JournalStory`, newest first, shown as the shop sells now (`storyFor`), reading time worked out from what shows | `site:stories`, `site:story:<slug>`, `site:settings` |
| `getMedia()` | the uploaded photographs | `site:media` |

Every read of stored content starts with `await contentLife()` (rows.ts) in place of
`cacheLife('hours')`: hours, and never past the next scheduled publication.

Tag names are `SETTINGS_TAG`, `documentTag(key)`, `PAGES_TAG`, `pageTag(href)`, `STORIES_TAG`,
`storyTag(slug)`, `MEDIA_TAG` in src/lib/site/documents.ts. Every read that fills in facts also
carries `site:settings`, so a policy changed in the office reaches every page that states it.
They are part of the static shell (no request data): call them in Server Components and pass what a
Client Component needs as props. Client Components never import src/server, and those of the shop bring
none of the office's checks (Zod and the schemas) to a customer's phone: a small function they share with a
schema lives in a module of its own (`link-kind`, `social`, `product-photos`, `review-words`;
tests/unit/shop-scripts.test.ts follows the imports).

## Facts (src/lib/site/facts.ts)

Stored words may contain facts, `{{returnDays}}`, `{{phoneLink}}`, `{{standardTimes}}`, replaced when
the page renders (`withFacts(text, values)`, `resolveFacts(document, values)`). `FACTS` lists each with
a label and description for editors, its group, whether it is a link, and `compute(settings)`. Derived phrases are facts of their own (the standard delivery
times sentence, the express cities, and the free-delivery rule: `{{freeDeliveryPromise}}`, "Free
delivery on orders of ₹999 or more", and `{{deliveryCharges}}`, "free on orders of ₹999 or more, and
₹79 below that", each "across India" or "on every order" once the fee or the threshold is ₹0; and
the cash on delivery terms, `{{cashOnDelivery}}`, "Cash on delivery is available on orders up to ₹3,000,
for a fee of ₹49", "free" at a fee of ₹0 and "currently unavailable" at a limit of ₹0, with
`{{cashOnDeliveryListed}}` for a list of payment methods, and beside it `{{cardsListed}}`, "Credit and
debit cards: RuPay, Visa, Mastercard and American Express"; and `{{missedDelivery}}`, what happens when no one
receives the parcel, which speaks of another attempt only while the courier makes one; and `{{refundPlace}}`, "your
original payment method", or "a UPI ID or bank account in your name" while cash on delivery is the only way to pay; and
`{{limitedReturns}}`, what is said of the items sold on other return terms, which speaks of an exchange only while the
shop offers exchanges), so words never need arithmetic on a fact, and never read "₹0 or more" or "a fee of ₹0". A number is a
fact by itself, and the words after it give its unit in the plural ("{{returnCheckDays}} working
days"): `withFacts` reads the unit in the singular while the number is 1. A fact written for the middle of a
sentence (`phrase`: the opening hours, the reply times, the pickup hours) takes a capital where it opens one.
The reply times, pickup hours and refund times are kept so by their schema (`midSentence`), however they are
typed: "Within one hour." is read as "We reply within one hour."
`unknownFacts(text)` lists names that are not facts (refused when saving); `strayBraces(text)`
finds braces that make no fact. **Inside a link's address** only the facts marked `address` in
`FACTS` may stand: `{{phoneHref}}` and `{{whatsappHref}}` (addresses of their own, worked out from the
checked telephone and WhatsApp numbers), and an email fact straight after `mailto:` (`mailto:{{email}}`);
`addressFactsProblem(href)` refuses any other when saving and in LinkField, judging the address as
written, since a fact's value may change after the check ("/{{season}}" read /about when saved and
"//other.example", another site, once the season was changed). The read-time schema keeps the
looser `hrefShapeAllowed`, so a value stored before this rule reads as it was saved; the
footer, like the announcement and inline links, shows the words of an address that is not one the
shop opens without a link. The settings that facts are worked out from (store, contact,
policies, delivery, appearance, sides) hold no facts; the announcement and menus may, and so may
three values of the store, which no fact is worked out from: the search description, the title words
and their one-side versions (`STORE_PATHS_WITH_FACTS`, src/lib/site/facts.ts). One fact is worked out
from the menus, `{{cardsListed}}`: it reads only the names of cards in the footer's payment marks
(`cardNames`, src/lib/pay-methods.ts), so a fact written in a mark never becomes part of another.

**Facts that follow the open sides** (spec/SIDES.md §12.3): `{{sidesPhrase}}` ("men") and
`{{clothingPhrase}}` ("men’s clothing") are worked out from `settings.sides`, which is pinned to men
only (group Store in Insert from Settings). The store-wide
wording follows the sides too: `storeWording(settings)` (src/lib/site/settings.ts) gives the
description (search engines, link previews, structured data) and the home page's title ("Stitchford: men’s
shirts", `homeMetadata` in src/lib/metadata.ts), each with the one-side version written in Settings, Store details
(`store.oneSide.description.women`, `.titleLine.men`…; empty keeps the main words); the root
layout's metadata uses it. The region line under the footer and the phone menu is a menus value
(`menus.footer.regionLine`) that staff write; it may use these facts.

**Adding a fact**: add a row to `FACTS` with a plain label and description; if the starting content
should use it, write it as `f.newFact` in the src/content builder (the content files take a facts
object `f`: `helpPagesWith(f)`, `servicesWith(f)`…). The unit test proves that the starting
content stored with token facts, resolved with the starting settings, is exactly today's content.

## Documents (src/lib/site/documents.ts)

| Key | Screen | Drafts | Edit permission | Facts |
|---|---|---|---|---|
| `settings.status` | Settings, Shop status (open, not taking orders or closed, from when and until when, the heading of the closed page and the message) | no | settings.policies | no |
| `settings.store` | Settings, Store details | no | settings.edit | no |
| `settings.contact` | Settings, Contact and legal | no | settings.edit | no |
| `settings.policies` | Settings, Policies (the money rules and every service promise) | no | settings.policies | no |
| `settings.delivery` | Settings, Delivery | no | settings.policies | no |
| `settings.announcement` | Site, Announcement | no | content.edit | yes |
| `settings.words` | Site, Standard wording | no | content.edit | yes |
| `settings.menus` | Site, Menus and footer | yes | content.edit | yes |
| `settings.appearance` | Settings, Appearance | no | settings.edit | no |
| `settings.sides` | no screen: pinned to men only (see "Men only") | no | none | no |
| `home.men` (and `home.women`, dormant: stored, never shown, listed or counted as a use) | Site, Home page | yes | content.edit | yes |
| `collections` | Site, Collections | yes | content.edit | yes |
| `journal.index` | Site, Journal (its page) | yes | content.edit | yes |
| `size-charts` | Catalogue, Size guide | no | content.edit | no |
| `messages` | Messages, Wording | yes | content.edit | details of its own (`facts: messageProblems`) |

**Adding a document or a setting**: add its schema (src/lib/site/settings.ts or content.ts, with
limits that fit the layout and messages in plain words), a row in `DOCUMENTS` (label, `changes` in
one line, `shopHref`, `officeHref`, `drafts`, `facts`, `edit`, `copy` for the copy checks), its
starting value in `startingDocument()` (built from src/theme or src/content), and, for a screen, a
row in `ADMIN_SECTIONS` and `SECTION_SOURCES` (src/server/admin/site/overview.ts). The next
deployment loads its starting value into the live database (`loadStartingContent` adds any missing
key). Amounts are paise; forms take rupees.

**Men only**: `settings.sides` is `{ women: false, men: true }`, stored by the starting settings and
changed by no screen (the schema still reads `{ women: boolean, men: boolean }`, at least one true).
Everything that follows from it is in "Men only" below.

## The office's engine (src/server/admin/site)

**Unfinished drafts.** Save draft checks a value with `checkForDraft`: it must have the editor's shape
(`editorShape`), hold no address of a kind the shop never links to (`unsafeAddresses`) and, for a page
or story, have a title. Everything else is left for publishing, when `checkForSave` runs in full. The
editors run the same full checks as staff type (`useToFinish`) and list what is missing as "To finish
before publishing"; the count beside the bar's state links to it. A preview draws what there is
(`drawablePage`, `drawableStory`, `drawableHome`, `drawableCollections`).

**Publishing at a set time.** `Publish on` (intent `schedule`, `publishAt` = "2026-10-29T10:00" in
Indian time) runs the full checks and keeps the draft with `scheduled_at`. Nothing runs at that
moment: `settled(row)` reads a row whose time has come as published, on the shop, in the proxy's lists
and in the office alike, and `contentLife()` ends the cached reads then. The first write after it
records the publication as a version (`settleLocked` in engine.ts). A cached read lasts at least
five minutes and the proxy's lists a minute, so the change shows within a few minutes. Saving
a scheduled draft keeps its time (and so runs the full checks); publishing, discarding, restoring or
unpublishing clears it; `unschedule…` takes it back and keeps the draft. Documents without drafts (settings other than the menus) take no time.

Every function takes the acting staff member (`StaffViewer`, or `{ id, role }`), checks the
permission itself (the action checks it too), validates, writes in one transaction with an audit
entry (`recordAction`, entity `document | page | story | media`), keeps a version in
`content_revisions`, then expires the cache tags and path lists (`expireSiteContent(tags, lists)` in
src/server/admin/shop-cache.ts: `revalidateTag(tag, { expire: 0 })`, so the next request waits for
the new words, also from the upload route handler; and `notePathsChanged('editorial' | 'collections'
| 'products')`, so the proxy answers a new page 200 and a removed one 404 at once). Results are
`SiteResult` = `{ ok: true, message, version, notes? } | { ok: false, message, fieldErrors?, conflict?, notes? }`.

| Area | Functions |
|---|---|
| Documents (`documents.ts`) | `readDocument(key)` (draft if any, else published, with `info`: version, hasDraft, who saved and published, when), `saveDocument(actor, key, value, version, { publish, at? })`, `publishDocument`, `unscheduleDocument`, `discardDocumentDraft`, `restoreDocument(actor, key, revisionId, version)`, `documentHistory(key)` |
| Written pages (`pages.ts`) | `listOfficePages` (`unlinked`: nothing links to it), `readPage(id)`, `pageHistory`, `createPage(actor, { section, slug, document, publication?, copied? })` (Duplicate goes through it with `copied`: a title and an address of its own, `copies.ts`, and one copy however often the form is sent), `savePage(…, { publish, at? })`, `publishPage`, `unschedulePage`, `discardPageDraft`, `unpublishPage` (allowed while linked; refused for fixed pages, but for About and Credits once nothing links to them), `removePage` (refused for fixed pages and while anything links to it, saying where), `movePage`, `restorePage`, `pageHref` |
| Journal (`stories.ts`) | `listOfficeStories`, `readStory`, `storyHistory`, `createStory`, `saveStory`, `publishStory`, `unscheduleStory`, `discardStoryDraft`, `unpublishStory`, `removeStory` (refused while anything links to it or the home page's journal section offers it), `restoreStory` |
| Photographs (`media.ts`) | `listLibrary({ q, kind })` (with where each is used; `kind`: `uploaded`, `built-in`, `product`, `undescribed`; the screen shows 48 to a page), `getUploadedPhotograph(id)`, `getBuiltInPhotograph(src)`, `replacePhotograph(actor, from, to)` (another photograph with its description wherever the site uses one, in the shop and in drafts, and in fabric swatches; not a product's own nor the picture for shared links), `uploadPhotograph(actor, bytes, details)` (processPhotograph: 2,000 px JPEG, stored by src/server/storage; the description may follow), `updatePhotograph`, `removePhotograph` (refused while used) |
| The menus and footer changed from another screen (`menu-links.ts`) | `changeMenus(actor, change)` (through the engine: versioned and audited; the menus on the shop and a draft of them that is waiting, which stays a draft), `addMenuLink(actor, { label, href }, 'menu' \| 'footer')` (the only way a link is added for the owner: in the menu a collection goes after the last of them and any other link before Sale; `footerWithLink` in src/lib/site/menus.ts chooses the footer column), `menuLinksTo(path)` (`lists`: the menus that link to it, filtered views and panel photographs included; `shown`: those whose link customers find, without one kept hidden), `linksFound(path)` (what the message says of them when a category or a collection is shown), `menusWithoutPage(path)`, `linkPageInMenus(actor, id, 'menu' \| 'footer')` (a page added from its own screen) |
| Addresses that change (`addresses.ts`) | `changePageAddress`, `changeStoryAddress`, `changeCategoryAddress`, `changeCollectionAddress` (a hand-picked one's), `changeFabricAddress` (a product's: `changeProductAddress` in `../products.ts`), `listOldAddresses`, `addOldAddress`, `removeOldAddress`. `moveAddress(tx, actor, { from, to }, out)` rewrites every link and choice of the address in the documents, pages and stories (published and drafts, each kept as a version), sends the old addresses that led to it to where it is now, a draft's included, and records the address itself once customers could have had it (`out`) or a text without room for the new one keeps it; one call for anything else that gets an address, and `movedLine` is what the message says of it. `withAddressesNow(schema, snapshot)` before an earlier version is restored |
| One change across the whole site (`rewrite.ts`) | `rewriteContent(tx, actor, change, { action, note, detail })`: every document, page and story, published and draft, each changed one kept as a version and audited (an address followed, a photograph replaced), with `published_at` and who did it where the shop shows the change. Never past the checks of what it changes: a text that would grow too long stays as it was (`changedWithinChecks`, src/lib/site/within-checks.ts), and the answer says where |
| What waits and what was done | `draftsWaiting()` (`waiting.ts`: every draft with where to open and preview it; on Overview and Site), `subjectsOf(entries)` (`../admin/audit-subjects.ts`: what an audit entry is about, by name, and where it is in the office) |
| Where things are used (`usage.ts`) | `whereLinked(href, except?)` (through an old address that leads there too: whatever is removed or taken off the shop is still linked to by it), `linkedPlaces()` (every address at once, for lists), `whereProductShown(slug)`, `whereStoryChosen(slug)` (the home page's journal section), `photographUsage()`, `placesSentence(places)` |
| Checks (`engine.ts`, `paths.ts`) | `checkForSave(schema, input, { before, copy, factsAllowed })` (schema, facts, copy checks; problems by field path; a link, product, story or category that `before`, the published value, already names and that is not in the shop is a note and never a problem: `missingIn` in src/lib/site/copy-checks.ts; what a document hides, a section, a link, an announcement, may be unfinished until it is shown again: `whileShown` round its schema and `hiddenIn` for the other checks, src/lib/site/while-shown.ts), `checkForDraft` (what an unfinished draft may not hold), `linkChoices()` (everything a link can open, by name and group, marked when it is hidden or not published), `linkableAddresses()` (and the old addresses that send visitors on to one of those, marked `old`), `sitePathIndex()` (the same as addresses), `shopProductSlugs()`, `offShopProducts()`, `conflictFor`, `changedPaths`; `currentFacts()` and `readableTitle(value, facts)` for any stored title staff read in a list, a usage line or a refusal ("About Stitchford", never "About {{name}}") |
| Editors (`editor.ts`) | `editorContext(published?)` (facts with values now, `linkableAddresses()`, and what the published words name that has no page, marked `missing`, so the editor’s own checks agree with the server’s), `loadDocumentEditor(key)` (document, history, context) |
| Pickers (`products.ts`) | `searchShopProducts(q, from)` (twenty from there, with how many there are), `pickedProducts(slugs)` (names, prices and photographs for ProductPicker). A list that knows a product only by its address (`productNamed` in src/ui/admin/ProductPicker/named.ts) has it looked up with `namedProductsAction(slugs)`; one left out of the answer is not in the catalogue |
| Screens (`overview.ts`) | `lastChange(section)`, `lastChanges(sections)`, `SECTION_SOURCES` |

**Histories and what was removed**: `revisionsOf` marks the versions that hold the words in the shop
now and the draft waiting by comparing the words, not the numbers. `VersionHistory` takes `of`
(whose versions; `olderVersionsAction` reads the next 50) and `viewHref` (the preview, which draws a
kept version with `?version=<id>` through `viewedVersion` in `viewed.ts`). A removed page or story
keeps its versions, the newest holding the words it had then (`keepWords`: its draft, else what was
published); `removedItems(kind)` and `bringBack(actor, kind, id)`, which brings those words back as a
draft (`removed.ts`), are the Removed list at the end of Pages and Journal.

**Versions and conflicts**: every form carries the version it was opened at. Saving over a newer
version is refused, with who saved and when: "Priya Nair saved this at 3:40 pm. Open the latest
version to see their changes.", or "You saved this at …" for one's own save in another tab
(`conflict: true`; the editor shows `ConflictNotice`). A form sent again after its answer was lost is
not refused over its own save (`done` and `versionIn`, src/app/actions/admin/site/shared.ts). A step that leaves the words
alone (Hide and Show, Pause, an order moved) neither carries nor raises the version, and one that must
raise it (Unpublish, Cancel schedule) hands it to the editor on the same screen (`moved` in
src/lib/site/editor-state.ts), so nobody's own step stands in the way of what they have typed. A save, a publish
and a restore look at this before anything else, so that the second of two people reads who saved first
and never that a link they did not touch is wrong; they look again inside the transaction, for two saves
at the same moment. Restoring an
old version saves it again as a new version (published at once for documents without drafts, as the
draft otherwise), after checking it again (a page it links to may have gone).

**Amounts and lines in words.** Any field may state an amount, written ("Shirts from ₹699") or as a fact: the shop
sets it in the shop face whatever face the words around it are in, by drawing the owner's words with
`<Typeset text>` (src/ui/Typeset; `InlineText` does so too). It draws a line break typed in a field of several
lines as one, so an address or opening hours keep their lines; `pageMetadata` puts a description on one line. A
new place that shows stored words does the same.

**Checks before saving** (`src/lib/site/checks.ts`, `copy-checks.ts`): problems block saving, each by
its field path (`blocks.3.text`, `link.href`): a link that is not a site address, https, tel or mailto (`linkKind`; a backslash never
makes a site address, since browsers read "/\\other.example" as another site), words written like a link that the
shop would show with their brackets (`unreadLink`: "[our size guide](our size guide)"; and any link in a field whose
words are shown as they are typed, a setting's, a product's, a message's: `whereWrittenAsLink`,
src/lib/written-links.ts, asked as they are saved, never when they are read), a fact inside an address
other than the telephone and WhatsApp addresses or an email after mailto: (`addressFactsProblem`, see
Facts), a site address with no page,
a photograph that is not one of the shop's own files or in the library's storage (`isPhotoAddress`:
/images/…, /uploads/…, Vercel Blob; another storage adds its host there, as in next.config.ts),
missing or poor alt text, a description for search engines over 160 characters with its facts filled
in, an unknown fact, a product not in the shop, a duplicate address (pages and stories). A link to the shop's own
page typed in full ("https://www.stitchford.com/help/care") is kept as its address in the shop (`withOwnLinks`,
src/lib/site/own-links.ts), so it is checked, counted and follows the page like any other. Words written for a
collection that has moved or gone since its screen was opened are refused (`lostCollection`), as nobody would find them. House-style
notes (exclamation marks, [BRACKETS], "A · B", "click here", the glossary, American spelling, straight
apostrophes, "10am") come back as `notes` and never block. The editors run the same pure checks as
staff type (`checkCopy`).

## Actions (src/app/actions/admin/site)

`documents.ts`: `saveDocumentAction` (form fields `key`, `version`, `value` = the document as JSON,
`intent` = `draft | publish | schedule`, `publishAt` with the last; `publicationOf(form)` in shared.ts
reads them), `unscheduleDocumentAction`, `publishDocumentAction`, `discardDocumentDraftAction`,
`restoreDocumentAction` (+ `revision`). `announcement.ts`: `saveAnnouncementAction` (named fields).
`photographs.ts`: `updatePhotographAction`, `savePhotographDetailsAction` (several at once),
`replacePhotographAction`, `removePhotographAction`, `pickerPhotographsAction(q, { products, from })`.
`products.ts`: `pickerProductsAction(q, from)`. Uploads: `POST /admin/site/photographs/upload` (multipart
`file`, reduced in the browser first by src/lib/photo-file.ts, `name`, `alt`, `credit`; content.edit; left out of the proxy so the body is not buffered
twice). Each action's first argument is typed `unknown` so it fits `useAdminForm`, `ConfirmDialog`,
`DraftBar` and `VersionHistory` alike. Add your area's actions as a new file here.

## Permissions (src/server/admin/permissions.ts)

| Permission | owner | manager | assistant | Covers |
|---|---|---|---|---|
| `content.view` | yes | yes | yes | Every Site and Settings screen, Categories, Fabrics, Size guide, previews |
| `content.edit` | yes | yes | no | Home page, collections, pages, journal, menus and footer, announcement, categories, fabrics, size charts, photographs, the words of the messages; restoring their versions |
| `settings.policies` | yes | yes | no | Shop status; Policies: the money rules (free delivery, the delivery and cash on delivery fees, express, the payment methods and their limits), the return window and the service promises; Delivery: working days, holidays, delivery times, PIN codes and couriers; restoring their versions (STITCHFORD.md §5) |
| `settings.edit` | yes | no | no | Store details, contact and legal, appearance; restoring their versions |
| `newsletter.manage` | yes | yes | no | Newsletter subscribers (add, mark as unsubscribed, remove, download) |

The navigation is grouped (`ADMIN_GROUPS`, `groupsFor(role)`): Shop, Catalogue, Site, Settings.
`permissionForPath` gives `/admin/site`, `/admin/settings` and `/admin/preview/…` content.view; each
section's own permission otherwise.

## Screens: the pattern

Every Site and Settings screen starts with `SiteScreenHeader` (`_shell/SiteScreen.tsx`): breadcrumbs,
the title, what it changes in one line (`ADMIN_SECTIONS[].description`), "View in shop" (new tab)
and "Last changed today at 3:40 pm by Priya Nair." from the audit log (shown only to staff who
may open the screen). Request-time parts render
inside Suspense.

Editors are Client Components fed by a Server Component: the document, its version, the state line
(`draftLine(info)` for documents with drafts), `historyRows(history)`, `context.facts`,
`context.linkChoices`, and `readOnly` for someone without the edit permission. Group the form's parts with
hairlines, one primary button (in `DraftBar`), problems beside each field (`form.errors[path]`), notes
in `CopyNotes`, `VersionHistory` below. `DraftBar`, `VersionHistory` and the dialogs hold forms of
their own, so they sit outside the editor's `<form>` (DraftBar's buttons submit it by id). For
documents edited as a whole, keep the value in state and send it as JSON (`<input type="hidden"
name="value" value={JSON.stringify(value)} />`); `getIn`, `setIn`, `moveItem`, `errorsUnder` and
`errorsAfterReorder` (src/lib/site/edit.ts) help map the server's paths to fields. Hold the value
and version with `useDocumentState` (src/ui/admin/DraftBar): when a newer version reaches the page
while staff have typed, it keeps their words and the version they typed on, so saving is refused as
a conflict instead of writing over someone else's change. What is typed while a save is on its way
is not in it: it stays unsaved, on the new version (src/lib/site/editor-state.ts). A form that is
left, closed or emptied once it is saved holds its fields instead while it is on its way
(`<fieldset disabled={form.pending}>`), or keeps what was typed since.

**Preview convention**: a staff-only preview is a page under `/admin/preview/<kind>/<id>` in the
`(preview)` route group: it calls `requireStaff('content.view', path)` inside Suspense, reads the
draft, fills in facts from `readStoredSettings()` (fresh), and renders the shop's own component inside
`<PreviewFrame what="the draft of …" backHref shopHref>`, which adds the Preview band and the shop's
frame (`current` when nothing is waiting to be published, so the band does not call it a draft). What
the shop leaves out or adds, the preview does too: a page's words go through `pageAsShown`, which the
shop's own pages are read through, and its side menu and the menus come from `getSettings()` and
`menusOnShop`. Office pages are noindex (layout metadata and the proxy's X-Robots-Tag). Worked example:
`/admin/preview/pages/[id]`. The editor's `DraftBar previewHref` links to it (new tab). A product's preview,
`/admin/preview/products/[slug]`, needs only `products.view`: `getProductPreview` (catalog.ts) reads any
product, with the details kept by Preview changes when `?changes=1`, into the shop's own `ProductView`.

**Words not saved** (src/lib/site/kept-words.ts, `KeptWords` in src/ui/admin/DraftBar): every editor with
drafts keeps what is typed in the browser (localStorage, 14 days, one entry for each screen and staff
member) until it is saved, and offers it back the next time the same person opens the screen there (the
page says whom it was drawn for: `staffId`). It is kept with the document as it was stored when typing began,
so only what was changed goes back into the document as it is by then
(`rejoin`, src/lib/site/rejoin.ts: field by field, and lists item by item, whether sections were added,
moved or taken out): what a colleague has published in the meantime stays, and only where both changed
the same words do the restored ones stand. A screen that edits one part of a document others edit too
(one collection's words, or what every collection shares) keeps that part alone (`collectionPart` and
`SHARED_PART`, src/lib/site/collection-parts.ts); an entry kept as a whole document there is dropped. A
preview may be framed by the site itself and by nothing else (next.config.ts), for its Phone width.

## Worked example: the announcement, end to end

1. **Schema and starting value**: `announcementSettingsSchema` in settings.ts: the usual announcement
   (on, text ≤ 140; optional: shortText ≤ 60, link label ≤ 32 and address), whether checkout shows it,
   and `days`, the one for certain days: the same words with an optional first day and a last day,
   which a save needs. A value stored while the announcement had one line with dates reads as the one
   for certain days, with the usual one hidden (`announcementNow`). The starting value from
   `store.announcement` with `on: true` (starting-settings.ts); `DOCUMENTS['settings.announcement']`
   (content.edit, facts allowed, `announcementFields` for the copy checks).
2. **Shop**: `SiteHeader` and, when chosen, `CheckoutHeader` render `AnnouncementBar` (src/ui/AnnouncementBar)
   from `getAnnouncement()`: the one for certain days on its days (India's date), else the usual one,
   or nothing. The cached copy lasts no longer than the next of those days (`announcementChangesAt`),
   since no save marks the day it begins or ends; tagged `site:settings`.
3. **Screen**: `/admin/site/announcement/page.tsx`: `SiteScreenHeader section="site-announcement"`,
   then in Suspense `requireStaff('content.view')`, `loadDocumentEditor('settings.announcement')`, and
   `AnnouncementEditor` with the value, version, state line, facts, addresses, history and `readOnly`.
4. **Editor** (`AnnouncementEditor.tsx`): a live preview of the bar as it is today and, in one line
   (`announcementPlan`), what comes next, with facts filled in; for each of the two announcements a
   Switch (hidden `on`, `days.on`), the lines with `FactsMenu` and `LinkField` (`link`, `days.link`);
   the days; `checkout`; hidden `version`; `useAdminForm(saveAnnouncementAction)`; `ConflictNotice` on `conflict`, else `FormAlert`; `CopyNotes` from
   `checkCopy` as staff type; `DraftBar drafts={false}`; `VersionHistory` with `restoreDocumentAction`.
5. **Action**: `saveAnnouncementAction` → `authorizeStaff('content.edit')` → `announcementFromForm`
   → `saveDocument(actor, 'settings.announcement', value, version, { publish: true })` → `refresh()`.
6. **Engine**: checks (schema, facts, copy) → transaction: lock the row, refuse a newer version, write
   `published` and `version + 1`, keep the revision, audit `document.saved` with the changed paths →
   `expireSiteContent(['site:doc:settings.announcement', 'site:settings'])`. The next shop page load
   shows the new line.
7. **Tests**: tests/integration/site-cfound.test.ts (roles, conflict, restore, audit, tags) and
   tests/e2e/site-cfound.spec.ts (change it in the office, see it on the shop, turn it off, restore).

## Written pages and the journal (Site, Pages and Site, Journal)

**On the shop.** Every written page and story is read from the database through `@/server/site`:

| Route | Reads | Notes |
|---|---|---|
| `/help/[slug]`, `/legal/[slug]`, `/about/[slug]`, `/offers/[slug]` | `getPage(href)`; `generateStaticParams` from `listPages(section)` | A page published later renders on its first visit (dynamic params, no rebuild); `notFound()` when there is none. `instant = false`, as the side home. |
| `/about`, `/credits` | `getPage(href)` | Two of the fixed pages (`FIXED_PAGES`): never removed or moved; 404 while unpublished. |
| `/journal` | `getDocument('journal.index')`, `listStories()` | `JournalIndexView` (shared with the journal page's preview); 404 while the journal is hidden |
| `/journal/[slug]` | `getStory(slug)`, `listStories()` for Read next; `generateStaticParams` from `listStories()` | `StoryArticle` (shared with the story preview); Read next is `readNextFor(story, stories)` (read-next.ts): the story chosen, or the newest other story when none is chosen or it has gone |
| home page journal section (`[side]/HomeSections.tsx`) | `shownStories()` through `homePicks()`: the stories chosen in Site, Home page, or this side's newest leading, then the next three | see "Home page and collections" below |
| `sitemap.ts` | `listPages()`, `listStories()` | `lastModified` from `updated` and the story's date; New in, Sale and All products while they are shown (`getStandingCollections()`) and hold products, a category with products, and /fabrics while a fabric is shown (`getFabrics()`) |

`ShopContentPage` (src/ui/ContentPage) renders a page as the shop does: the section links beside it
from the live footer (`sectionFor(href, settings.menus.footer.columns)`), "On this page" from its
headings, the product cards its Product sections show, and FAQPage structured data from its
questions. The proxy's editorial list (`readEditorialPathsWithSides()` in src/server/editorial-paths.ts)
lists every published page and story with its side (a story for one side carries it; everything
else null), so a page published answers 200 at once and one taken off 404 at once.

**Campaign pages** (section `offers`, at /offers/<name>) for a festival, a launch or a sale: `CampaignPage`
(src/ui/ContentPage) draws the photograph across the whole page (`hero`), the title, the introduction,
one button (`actions`, the first), then the sections. Same drafts, preview, versions and link checks as
every other page.

**Last updated** (`updated`: the legal pages, and any other the owner dates). The terms promise that their
date shows when they were last updated, and their words also change when nobody edits them: with a
setting they state, or with the first item sold on other return terms. So the shop shows the latest of
three days: the page's own, typed in the editor (or "Set Last updated to today"); the day a change made
elsewhere in the office last altered what the page says; and, on the privacy and cookie pages, the day
the sides last changed (`readShownPage` in src/server/site/index.ts; the previews show the same). A page
without a date of its own shows none. The page's own is never a day to come: a later one becomes the day the
page is published, and one set to the day it was saved, or to the day it was to be published on, moves
with the time it is published at (`datedFor`, src/server/admin/site/pages.ts).

The second is kept by `dateChangedPages(before)` (src/server/admin/site/page-dates.ts): `before` is what
`wordsOfDatedPages()` read of every page with a date, as the shop shows it, just before the change, and
each page that reads differently after it is given that day, in the row `page-dates` of
`site_documents`, by the page's id. A change that leaves a page's words alone leaves its date. It is
called for every document that goes on the shop (saved, published or restored: Settings, the menus…), every
change to a product, a category shown or hidden, and links renamed with what they open. Anything new in
the office that can alter a page's words calls the two in the same way, the second after the cache
tags are expired. Three changes are left to whoever makes them: an edit of the page itself, a
deployment (which moves `UPDATED` in src/content/legal.ts with the words), and the menus published at a
set time, when nothing runs (the terms list the cards of the footer).

**Links to something not on the shop.** `openAddresses()` lists the written pages, the journal and its
stories, fabrics, collections and products that answer now; `leadsSomewhere(href, open)` says whether
a link to one of those parts opens (any other address is left alone). The shop shows a link that does
not as plain words (`withOpenLinks`), and leaves out a button, tile or menu link; the stored words
keep it, so it comes back with the page. The office's dialogs that take a product, page, story or
collection off the shop list where it is linked from (`LinkedFrom`).

**The journal on or off** (`journal.index.shown`, on unless the owner hides it): while hidden,
`journalShown()` in stored.ts empties `listStories()`, `getStory()`, the proxy's list, the sitemap
and the home page's journal section, and every link to the journal goes as above. The office's
previews read the stories all the same (`whileOff`). Shown but without a story yet, or with none left, it says so on
its page, which then stays out of the sitemap and out of search engines until there is one. `journal.index.kinds` are the categories a story
can be given (one to eight, starting with `JOURNAL_CATEGORIES`: Fit, Fabric, Care); a story keeps a
category later taken off the list until it is given another. The SQL in
drizzle/0033_story_kinds.sql renames the categories of the earliest stories (Fittings, Making and
Travel) to these.

**"Show this when the shop sells" and "Wording for one side"** (spec/SIDES.md §12). Every section,
list point, table row and photograph of a gallery may carry `shownWhen` (`['both', 'women']`: the
states it shows in; absent: always); paragraphs, headings, notes, quotes, list points, figure titles
and captions, a page's description and introduction may carry `oneSide` (`{ women?, men? }`: the
words used instead while the shop sells one side). `scopeOf(settings.sides)` gives the state;
`pageFor`, `storyFor` and `blocksFor` (src/content/text.ts) apply it (a gallery left with one
photograph becomes a photograph beside the words; reading times count what shows). The shop sells
men only, so the starting content sets none of them (tests/unit/sides-content.test.ts checks it);
they are read for what an older database stored, and the editors show the fields only while one is
stored. `normaliseShownWhen` stores all three ticked as no condition; `shownWhenLine` says a condition
in the office's words. The editors' live checks (`sideNotes`, `wordingNotes` in
src/lib/site/side-checks.ts) note a heading with nothing under it in a state, two photographs in a
row of which both or neither show, and words that pair the sides ("women and men") where they show
with one side off; the server refuses a condition with nothing ticked.

**Office screens** (content.view to read, content.edit to change):

| Screen | What it does |
|---|---|
| `/admin/site/pages` | Every page by type (Help, Legal, About, Campaign) with its status or the time it is scheduled for, web address, "Not linked from anywhere", and who changed it last; Add page |
| `/admin/site/pages/new` (`?section=`) | `PageEditor` with a blank page: page type, web address (worked out from the title, editable until added); the first Save draft or Publish adds it and moves to its screen |
| `/admin/site/pages/[id]` | `PageEditor`: title, description for search engines (with its count of 160 characters, facts filled in), introduction, Last updated (with Today; publishing with an older date offers "Set Last updated to today" in the bar, ticked: `dateToday`), buttons after the introduction (two at most, the first filled), the sections (`BlockEditor`); replacement text for the description and introduction; a campaign page's photograph and its one button; To finish before publishing; DraftBar (Save draft, Preview, Publish on, Publish, Discard changes); Links to this page (where it is linked from; Add to the footer, Add to the menu once published); Duplicate page (`duplicatePage`: a draft of its own with "(copy)" after its title, at a free address); Unpublish and Remove (`TakeOff`: unpublishing lists the links left behind, removing waits for them to go; never for a fixed page, but About and Credits can be unpublished once nothing links to them, `mayUnpublish`, Credits after a warning about the photographs and data it credits); VersionHistory |
| `/admin/site/journal` | Every story with its status, category and date; the journal page; Add story |
| `/admin/site/journal/new`, `/admin/site/journal/[id]` | `StoryEditor`: web address, title, summary, description, category, byline, date, background colour, the main photograph and the card photograph (`PhotoPicker`, upload in place), each with its crop, its title and caption with replacement text, the sections, the reading time as the shop works it out, Shop the story (`ProductPicker`, six at most), Read next (optional: the newest other story unless one is chosen); a date still to come is offered as the day to publish; the same bar, Duplicate story, Unpublish, Remove and history |
| `/admin/site/journal/intro` | `JournalIndexEditor`: Show the journal, the page's title, description and introduction, and the story categories (`journal.index`, drafts) |
| `/admin/preview/pages/[id]`, `/admin/preview/stories/[id]`, `/admin/preview/journal` | The drafts in the shop's own components (`ShopContentPage`, `StoryArticle`, `JournalIndexView`), shown as the shop sells now |

The editors are fed by `loadPageEditor(id)`, `loadNewPageEditor()`, `loadStoryEditor(id)`,
`loadNewStoryEditor()` (src/server/admin/site/written.ts: the value, its versions, the facts and
link choices, the products its sections and Shop the story show, the stories Read next can offer, what
links to it, the shop's state) and `blankPage()`, `blankStory(today, readNext)`.

**Actions** (src/app/actions/admin/site/pages.ts, stories.ts; every one `authorizeStaff('content.edit')`,
then the engine checks again): `savePageAction` (`value` = the page as JSON, `intent`; without `id`
it adds the page at `section` and `slug`, publishing it at once with intent publish; the result
carries `id` and `href`), `unschedulePageAction`, `discardPageDraftAction`, `unpublishPageAction`,
`removePageAction`, `linkPageAction` (`place` = menu or footer), `duplicatePageAction`, `restorePageAction` (+ `revision`; the result carries the restored `value` for
the editor); `saveStoryAction` (without `id`: adds at `slug`),
`unscheduleStoryAction`, `duplicateStoryAction`, `discardStoryDraftAction`, `unpublishStoryAction`, `removeStoryAction`, `restoreStoryAction`. The
journal's page uses `saveDocumentAction` with `journal.index`.

**BlockEditor** (src/ui/admin/BlockEditor; the pure parts in src/lib/site/block-editing.ts): the
sections of a page or story listed by kind and first words (facts filled in), each opened to its own
form; Add section (end) and Add section below (in an open section) open the plain menu
(`BLOCK_KINDS`: Paragraph, Heading, Subheading, List, Table, Note, Terms and descriptions,
Questions and answers, Photograph, Photographs side by side, Quote, Button, Product, Products, and
Size chart on pages); Up, Down and Remove name their section, Remove has Undo; an open section also has Move to position and Duplicate section (`copyBlock`: a heading's copy gets an address of its own); a heading's address is worked out
from its words while it is new (`anchorFor`, kept apart from the others) and editable (questions, tables and rows of
products get theirs as the page is drawn, no two alike: `blockIds`, src/ui/ContentPage/Blocks.tsx); tables add,
remove and move columns (`addColumn`, `removeColumn`, `moveColumn`), mark Numbers columns and add
rows; photographs through PhotoPicker with their place on the page; products through ProductPicker;
Products shows up to eight chosen, or the newest of a collection; Add link writes `[words](address)`
with a LinkField (`linkWritten`); Bold and Italic write `**words**` and `_words_` (`markedWords`; read by `parseInline`
in src/content/text.ts, and left out wherever plain words are needed); the FactsMenu; "Visibility" and
"Replacement text" (`SideOptions`) on every section, point, row
and gallery photograph; the live copy checks and side notes under each section, and the server's
problems beside their fields (the sections with one open themselves, as do empty ones, so a new
page's first paragraph is ready to type in). Remove's Undo puts the section back into the sections as
they are then, keeping changes made since. Shown at `/styleguide/admin`.

**Ids in the editors.** With Cache Components the office keeps a screen it has left mounted but
hidden, so after moving from one page's editor to another both are in the document. Every id in
the editors is made with `useId()` (the form the DraftBar's buttons send, each field and its label,
the headings sections are labelled by): a fixed id would be in the page twice, give a field two
labels, and could make Save draft send the hidden editor's form. Keep to this in any editor.

## Store settings, live everywhere (Settings and Site, Menus and footer)

**How the shop reads them.** Every value of src/theme/store.ts and src/content/facts.ts (`facts`,
`standIn`) is read from the live settings, apart from the fixed values listed below. Server
Components and server modules call `getSettings()` (cached in the static shell, tag `site:settings`)
or `getShopRules()`; the pure functions that used to read store.ts take what they need as an
argument: `deliveryOptions(pin, state, now, rules)` (express only while `rules.expressOn`),
`isExpressEligible(pin, rules)`, `expressOffered(pin, rules)`, `zoneFor`, `dispatchDate(now,
rules, method)` (src/lib/delivery.ts: standard orders leave after the days it takes to prepare them, express ones the
same day before the cut-off), `totals(lines, rules, { delivery, remote, payment, placeOfSupplyStateCode })`
(pricing.ts: the goods, the discount, the delivery fee, or the remote one, free from its threshold, the cash on
delivery fee when cash is chosen, the GST inside each fee at the highest rate among the lines, the
total, and the UPI and cash-on-delivery limits), the refund dates
(`refundWindow(speed, windows)`, `refundExpectedBy`, refunds.ts), `deliveryParagraphs(price,
name, settings)` (product-page.ts), the structured-data builders (`organizationNode(settings)`,
`productJsonLd(product, settings)`…), `pageMetadata({ store: settings.store })`, `titleTemplate(name)`,
`carriers(name)`. A module-level constant built from a store value became a function. Client
Components receive values as props from their server parent (the header passes the menus, the
brand and the WhatsApp link to MegaMenu, MobileMenu and SearchDialog; checkout passes the rules to
CheckoutForm and PaymentOptions; the product page passes them to BuyBox and PinCheck) and never
import src/server. Components deep in the page that state the store's name or customer care
(the sign-in form and drawer, the error pages) read `useBrand()` / `useClientServices()` / `useWording()` from the
`BrandProvider` the root layout renders with the live values. `STARTING_RULES` and
`startingSettings` are for tests and the styleguide only.

**What an order keeps.** Order placement (`placeOrder`) reads the same cached live settings checkout
read: the fees and the free-delivery threshold, whether express is on (an express order is refused
while it is off), the express PIN codes and fee, the payment limits (UPI, cash on delivery) and the
UPI payee. The order keeps the fees as charged, with the GST inside each and its rate (`delivery_fee`,
`cod_fee`, `delivery_fee_tax`, `cod_fee_tax`, `fee_gst_rate`; migration 0011), so a fee changed
later applies to new orders only and the invoice gives each fee a row (`orderFees` in
src/lib/tax-invoice.ts).
It charges only what the shopper saw: the form posts the lines
and the total its page showed (`expected`), and when the bag's lines differ ("Your bag has changed.
Please review it and place your order again.") or the total worked out now differs (a fee or a price
changed in the office while checkout was open: "Your total is now ₹20,000. You have not been charged.
Please review your order and place it again.", `totalChangedRefusal` in src/lib/checkout-changes.ts),
nothing is reserved or charged; the result carries `changed: { total, lines? }`, `placeOrderAction`
refreshes the page, and checkout shows the new total on Pay. `expected.shownAt` is when the page was drawn: when
the bag has changed or is empty and this customer has placed an order of exactly those lines since then (the
answer to a cash on delivery order was lost, or another tab placed it), the answer is that order, and its
confirmation opens (`placedSinceShown`). Each new order records the seller (`orders.seller`:
legal name, address, GSTIN and its state, from Contact and legal; migration
drizzle/0006_order_seller.sql) and its return window in days, its return fee and how its items come back
(`orders.return_days`, `return_fee` and `return_courier_cap`: the most repaid of the customer's courier charge,
empty for doorstep pickup), so a new GSTIN or a shorter return window applies to orders placed after the change:
the invoice, CGST + SGST or IGST, the return request and the account's "Return by" keep what the order was sold
under. Read them with `orderSeller(order)`, `orderReturnDays(order)` and `orderReturnTerms(order, policies)`
(src/lib/invoice.ts), never from the settings now. GST on clothing (the price limit, the two rates, the day they began and the next change)
is in Contact and legal too: `clothingRatesOn(rules.clothingGst, now)` (src/lib/gst.ts) gives the rates of a
moment, `totals` takes `now`, and each line keeps the rate it was sold at. The number, date, prefix,
PAN, signatory and note of a GST invoice are kept with the order when it is packed (src/server/invoices.ts). An order placed before they were recorded was sold under the starting content
(src/theme/store.ts): every deployment stores those values with any order that has none
(`backfillOrderSellers` in load.ts, run by scripts/setup-db.ts; the seed's sample orders carry
them too), so no later edit of store.ts can move an issued invoice or an open return window, and the
helpers give the same values for an order placed by the previous build while a deployment was under
way, until the next one fills it in. Gift wrap and gift notes are not offered (STITCHFORD.md §5): the
bag and orders have no columns for them (drizzle/0009_no_gift_wrap.sql), and a note sent with an
order is not read. Messages (src/server/messages.ts) name the store, customer care and
the courier as they are now; their wording is the owner's ("The words of the messages" below).

**The screens** (every one `SiteScreenHeader`: what it changes, View in shop, last change):

| Screen | Document | Who changes it | What it holds |
|---|---|---|---|
| `/admin/settings/status` | `settings.status` | managers and owners | Open, Not taking orders or Closed (radio cards); "From", an optional date and time in India at which the shop stops taking orders or closes by itself, and "Opens again on", after which it is open by itself (a time already past is refused, and the second must follow the first); the heading of the closed page, the message customers read, and Preview, the closed page with what is typed (`/admin/preview/closed`). See "Shop status" |
| `/admin/settings/store` | `settings.store` | owners | Name, wordmark, the office's name; the logo for light and dark backgrounds and the icon (`BrandFileField`: uploaded as they are chosen to `settings/store/upload`, shown in the shop once saved); the home page's title words and description for search engines, facts allowed, with a search-result preview; the verification codes from Google and Meta (`verification`, the code or the whole tag; `siteMetadata` writes the tags on every page); how a text wordmark fits the header (`WordmarkPreview`); the picture for shared links (`SharePictureField`); the season; the wording while one side is closed |
| `/admin/settings/contact` | `settings.contact` | owners | Customer care (telephone: a landline, a mobile or a toll-free 1800 or 1860 number, src/lib/site/telephone.ts; email; hours), WhatsApp (offered or not, and its own number), the company (CIN, optional; legal name, registered office, GSTIN with the GST state it implies, and that a new one applies to new orders only; the UPI ID for payments), the address and telephone for parcels and returns (optional: blank is the registered office and customer care; src/lib/site/parcels.ts, read today and never from an order: the address labels, `{{returnAddress}}` on the help and legal pages, the messages, the customer's account and the return in the office), the manufacturer when it is another company (named on product pages and by the terms of sale), the GST invoice (the prefix of its number, PAN, signatory, a note, and the note printed on packing slips, `packingNote`; the next number is changed below the form, `InvoiceNumbers`, and never to one already used), GST on clothing with its next change, the Grievance Officer |
| `/admin/settings/policies` | `settings.policies` | managers and owners | Returns and refunds: the days, how items are returned (doorstep pickup, or the customer sends the parcel) with the pickup hours and the most repaid of the customer's courier charge (blank: none), the return fee (₹0 is free; never charged when a reason is marked Our fault), exchanges offered or not and how the new size is delivered (at the pickup, or sent afterwards), the terms of Sale items, and the reasons a customer chooses from (words, order, offered, Our fault; one field, `returnReasons`). The days, the fee, the way back and each item's terms are kept with the order when it is placed (`orderReturnTerms`, src/lib/invoice.ts); delivery fees: free standard delivery from (rupees), the standard fee, a fee for remote areas (optional), express offered or not (a choice), its fee, the amount it is free from (optional) and its cut-off hour; payment: each way to pay on or off and in the owner's order (one field, `payMethodsText`), the UPI limit and the minutes an unpaid order keeps its items (10 to 60); cash on delivery: its smallest and largest order, its fee, the PIN codes (or their first digits) without it, and which orders wait on hold until the customer has confirmed them (`codCheck`: none, a customer's first, all); orders and stock: the most of one item and of all items in an order, the smallest order, low stock shown to customers or not and from how many, the office's own low stock number, Notify me; checkout: ordering without an account, delivery instructions, the GSTIN field, the newsletter tick; customers cancelling an order online until it is packed (`customerCancelOn`, off to start with; the `howToCancel` fact follows it); and every other service promise (refund times, reply times…). No alteration window, alteration time, fitting length or careers address: Stitchford offers none of them (STITCHFORD.md §8) |
| `/admin/settings/delivery` | `settings.delivery` | managers and owners | Working days (the weekdays of dispatch and of the courier, days to prepare an order, the same-day cut-off, holidays); standard working days by zone; express PIN code prefixes and the cities phrase customers read; remote prefixes; PIN codes not served and their message; PIN codes added or corrected; the couriers with their tracking addresses, the usual one first; the delivery code. Its lists of rows are each one hidden field (`listText`, `rowsFrom`; settings/_form/lists.tsx) |
| `/admin/site/menus` | `settings.menus` | managers and owners | The navigation (order, sale emphasis; where each link shows: computers and phones, one of them, or hidden; the panel a category's link opens on computers: none, with its first product, with a chosen product or with a photograph and words; the number of items beside the categories, on or off; the two-sided shop's Women menu, if one is stored, is kept unread), the phone menu's links, popular searches, the store's pages on social media (up to 6; `SocialLinks` in the footer and the phone menu, `sameAs` in the structured data), the footer's newsletter (offered or not: switched off, the footer, checkout, account and the order page stop offering it and sign-ups are refused; its title and line), its columns and links, the payment marks (the cards among them are also named at checkout, on the payment page and in the terms) and the optional sentence and region line; every address checked with LinkField |

**Shop status** (`settings.status`; src/lib/site/shop-status.ts, pure; src/server/shop-status.ts).
*Not taking orders*: browsing, the wishlist and the bag go on; the bag, checkout and the payment page show
the message in place of their buttons (`ShopStatusNotice`), and `placeOrder` and `retryPayment` refuse with
`notTaking` (`notTakingOrders`, read from the database each time); a payment already begun may finish.
*Closed*: src/proxy.ts answers every page with `/closed` (src/app/(closed)), status 503 with Retry-After and
no-store, except the office, `/account`, `/track`, `/order`, the payment pages, the help and legal pages, `/api`, `robots.txt` and files
(`answersWhileClosed`), and except to signed-in staff, whose pages carry `StaffBar`. The proxy keeps the
status for two seconds and forgets it when it is saved in this process. With "From" set the shop
is open until then: `statusAt(status, now)` answers for every reader, `changesIn` tells a page that is open when to
ask again, and `plannedLine` is the sentence on the office's Overview ("The shop closes on…"). The heading is the
title of `/closed` too. While "Opens again on" is set,
delivery dates count from it, Retry-After gives it, and past it `statusAt` says open with nothing saved;
with no time set, no delivery date is given. The heading and the message are not on the screen while Open is
chosen, nor the heading under Not taking orders, so one of them that is refused then becomes the standard one and the status is saved (`saveSettingsAction`); a version whose
dates have passed cannot be restored.

**Working days** (src/lib/working-days.ts, pure) are counted in one place: `addWorkingDays(from, days,
'shop' | 'courier', calendar)` with the holidays left out of both, for dispatch and delivery dates and return
pickups (the courier's days). Refunds count the bank's days (`BANK_DAYS`: Monday to Saturday), whatever the
shop's are. `ShopRules` is a calendar. An order keeps both dates it was given, `dispatchBy` and
`estimatedDelivery`; `placeOrder` refuses once, saying the new date, when the one worked out is later than
checkout showed (`expected.arrives`). Staff may move a delivery date to 30 days after it (or after today).

**Where the shop delivers.** `lookupPinCode` reads the office's own PIN codes before the country's table.
At a PIN code in `delivery.notServed` the delivery check says `notServedMessage`, and a saved address, checkout
and `placeOrder` refuse it as a delivery address (a billing address may be anywhere). The remote fee is
charged by `totals(…, { remote })` where `isRemote(pin, rules)`; the bag and checkout show it once the PIN
code is known (`cart.remote`, `getDeliveryTotals().remote`).

**Couriers and the delivery code** (src/lib/courier.ts, pure). An order is shipped with a courier that is on, or
with Own delivery, which has no AWB; `CourierLine` (src/ui/ParcelWords) and the dispatch message link to the
courier's tracking page when it has one: the list's address by the courier's name, or, once the courier is
renamed or removed, the one kept with the parcel (`shipments.tracking_address`; `returns` keeps one for each of its
three parcels: the pickup, the new size and what is sent back). `delivery.deliveryCode` is `none`,
`courier` (typed when shipped, optional) or `shop` (made then).

**The limits of an order** (src/lib/order-limits.ts, pure): `overLimits` gives the one sentence that says what to
change, as `cart.refusal`: shown in place of the bag's and checkout's buttons, and what `placeOrder` refuses with.

**Ways to pay** (src/lib/pay-methods.ts, pure). `policies.payMethods` holds the four ways in order, each on
or off, at least one on; `offeredMethods(policies)` (also `ShopRules.payMethods`) is those on whose
limit is above ₹0, and everything follows it: checkout and the payment page (`usableMethods`: offered, within its
limits, and cash on delivery only where `codAtPin`), the bag's UPI button, the product page's cash on
delivery paragraph, the footer's marks and sentence (`marksOffered`, in `getSettings`), the fact
`{{paymentMethods}}`, and any part of a page with `offered: 'upi' | 'card' | 'netbanking' | 'cod'`, or `'deliveryCode' | 'notify' |
'reviews' | 'limitedArea' | 'homeState'` for the other choices of Settings (src/content/types.ts `Conditional`: sections, points, table rows and questions; kept by the editor, which shows the
line under it). The server refuses the rest (`methodRefusal`, orders.ts). An unpaid order may become cash on
delivery (`retryPayment` with `cod` and the total shown): the fee is added, the open attempt withdrawn and the
order confirmed.

Managers and owners edit Shop status, Policies and Delivery (`settings.policies`: the money rules and how
orders are delivered are the managers' to change too, STITCHFORD.md §5). Owners alone edit the others,
which managers see read-only ("You can view these settings. Only owners can change them."); assistants
read every screen ("Only managers and owners can change them." on those three). Each value's
field lists **Pages that use this value**: the facts that follow it (`factsFollowing(group, path)`,
worked out by changing the value a little and seeing which facts move, so a new fact is covered
without a list to keep; the express switch also lists the express facts, `{{expressFee}}` and
`{{expressCutoff}}`, whose values do not move with it but whose words stop being true when it goes
off) and the stored pages, stories and documents whose words use one of them
(`factUsage()` in usage.ts, published or in a draft), each linked to its editor
(`whereSettingsStated(group, paths)`, src/server/admin/site/settings.ts). While express is off the
facts menu leaves the express facts out, and the copy checks refuse words that use them
(the checks are given `expressOn`), so no page can be saved, published or restored promising
express (STITCHFORD.md §5).

Policies that contradict themselves or each other in what customers read are refused on saving and on restoring,
beside the field to change (`policiesProblems`, src/lib/site/settings.ts, asked by `documentRefusal`): a refund
time of no days, or one that does not run from the shorter time to the longer; more days to check
a return than its refund is promised in (both are counted from the day the item is received); and a minimum
order above the most a payment method on offer takes. So are two delivery settings (`deliveryProblems`): a PIN
code both with express delivery and in a remote area, and a courier's tracking address without `{number}`. They
are not part of the schema, which falls back to the starting content for a whole document: a shop that
stored one before keeps its settings until they are saved again. The schema puts right what it can: "1 working
days", typed or stored, is read as "1 working day".

**The forms.** `SettingsForm` (settings/_form) holds every value as text named by its path in the
document (`returnDays`, `promises.refundWindow`, `standardDays.metro`), so a problem the schema
finds comes back under the field that shows it (`errorsByField`: a problem with one item of a list
goes to the list's field). `SETTINGS_FORMS[group].toForm` / `.fromForm` (src/lib/site/
settings-forms.ts) turn a document into fields and back: amounts in rupees as typed ("₹7,500",
"1,00,000") and PIN code prefixes as lists; nothing there judges a
value, so the schema's plain message is the one shown. `Section`, `SettingField` (`kind`: text,
lines, rupees, count, tel, email, list, hour), `LiveNote` and `useFormValues()` build a
screen; `loadSettingsScreen(group, path, statedPaths)` reads the document, its versions, who may
change it and where each value is stated. One primary button (Save, in `DraftBar drafts={false}`),
`ConflictNotice` on a newer version, `VersionHistory` with Restore.

**Actions.** `saveSettingsAction` (src/app/actions/admin/site/settings.ts: `group` = status | store |
contact | policies | delivery, `version`, the named fields; `authorizeStaff` with the screen's own
permission from src/lib/site/documents.ts (`settings.policies` or `settings.edit`), then
`saveDocument(…, { publish: true })`). The menus are saved whole with `saveDocumentAction`
(`settings.menus`, content.edit) and keep a draft, seen at `/admin/preview/menus` (`menusOnShop` in ./index.ts fills it in
as the shop would; `PreviewFrame menus`). Restore is `restoreDocumentAction` for all five, and its dialog lists what will
change (`changesOfVersion` in `viewed.ts`; `changesBetween` in src/lib/site/changes.ts, whose `TOLD` names every setting:
a new setting is added there, and tests/unit/site-changes.test.ts says so). Every save and
restore goes through the engine: the version check, the audit entry with the changed paths, the
version kept, and `site:settings` expired, so every page, message and sum follows from the next
request.

**The header's navigation.** The header reads the menus in its cached part (`SiteHeader`, static
shell), so the navigation's placeholder (`NavPlaceholder`, sent before anything streams), the mega
menu, the phone menu and the search dialog all show a saved change on the next page load.

**Fixed in code, and why** (src/theme/store.ts, not in the office): `storageKeys` (renaming a cookie
signs everyone out and empties their bags; the proxy and the session code read them before any
database), `locale`, `currency`, `timeZone` (prices, dates and invoices assume en-IN, INR and IST
throughout), `orderPrefix`, `returnPrefix` (existing order and return numbers, invoices and the
lookups that parse them depend on them). The proxy reads only these and the stored path lists.

Besides store.ts, these are fixed in code on purpose:

- **The wording of invoices** (the tax invoice's headings and legal lines in src/app/(print)/invoice,
  and `invoiceText` in the emails that hold one, src/server/message-details.ts): legal wording built
  around each order's data; the seller in it follows the settings. Under the title of a tax invoice, "Original for
  recipient"; at its foot the line to sign on when there is an authorised signatory (Settings, Contact and legal),
  and the sentence that it is computer-generated and needs no signature when there is none.
- **The sentences a message's details say** (src/server/message-details.ts: what is refunded, how to
  return an item, the delivery code) and which messages there are, and the notices to the office.
- **The shop's own size systems** (`SIZE_SYSTEMS`, src/lib/admin-products.ts): shirts, T-shirts and
  one size, whose charts have the Indian size and the chest each size fits, which the size finder and
  the conversion line ("M (40) fits a chest of 38½ to 40 in (98 to 102 cm).") read. The charts'
  measurements are edited in Catalogue, Size guide, where the owner also adds charts for other
  garments (below), and a product may be sold in any size typed. One size
  is refused for a product with several sizes, and one stored so before reads as shirt sizes
  (`asSizeSystem`), so the size chosen is always named.
- **The woven labels** (`PRODUCT_LABELS`: New season, Bestseller): a DESIGN.md component (the neck
  label) with its own capitals and sky colouring, each word checked to fit the label.
- **The five house typefaces** (`HOUSE_FACES`, src/theme/faces.ts: Albert Sans, then the four serifs of
  the Reskin board) and the interface face: next/font must name each face in code, and each was
  checked at the house sizes (amounts are never set in it, so none needs the rupee sign); Settings,
  Appearance chooses among them. To offer another, edit src/theme/fonts.ts, faces.ts and
  house-faces.ts together. The Credits page names the one in use, with its makers and a link to its
  project (`{{headingTypeface}}`), so the choice never leaves an untrue credit behind.
- **The wordmark's drawing** (`WORDMARK`, src/theme/logo.ts) and the icons rendered from the mark
  (scripts/brand/icons.mjs): the drawing shows until the owner uploads a logo, while the wordmark in Settings, Store details is the
  word it spells; a wordmark typed instead is set as text, so changing the name never leaves an old
  drawing in the header. A new drawing, mark or share image means editing those files.
- **How long personal data is kept** (src/lib/retention.ts): the scheduled job deletes by it
  (src/server/old-data.ts), and the starting privacy policy's words are made from it. The page can be edited in
  the office, and the job does not read it: change a period in both (the page's editor asks for it).
- **The fixed pages** (`FIXED_PAGES`): /about and /credits, /legal/terms, /legal/privacy,
  /help/delivery, /help/returns, /help/contact and /help/size-guide. Checkout, sign in, the bag,
  product pages and other screens link to them by address, so they can be edited but never
  unpublished, removed or moved; no screen links to /about or /credits, so those two can be unpublished once no menu or page does. The Fabrics page's closing line links to one journal story
  (`oxford-poplin-or-linen`) and goes while that story is not published.

Two places keep the starting content as a fallback rather than a live read: the global error page
(`src/app/global-error.tsx` replaces the root layout when it fails, perhaps reading the settings, so
it states the values the tab last showed, `lastKnownBrand()`, or the starting ones, which it takes from
`src/lib/site/starting-error.ts` because every page loads it) and
`themeColor` in the root layout's viewport (a live read of Settings, Appearance's page ground in
`generateViewport`, with the starting value as its fallback).

## Standard wording (Site, Standard wording)

`settings.words` (src/lib/site/wording.ts: `WORDING_PARTS` names each part and where it shows) holds the
heading and text of Page not found with its links, the empty bag and wishlist, a search without
results (its text: the heading names what was searched for), the error page and signing in, with the
benefits of an account; the headings of the order confirmation, with a sentence of the owner's own; and
the introduction and the two notes of Track an order. `fields` of a part names its texts for the screen,
the checks and the history, and `view` a page that shows them. A wording saved before a part was added
reads it as `WORDS_ADDED_LATER` (wording.ts). A text may hold links, bold, italic and facts, and may be
left empty. Server Components read it from `getSettings().words` (Page not found, the search and sign-in
pages, the order confirmation, Track an order), Client Components from `useWording()` (the bag drawer, the
wishlist, the search panel, the sign-in drawer, the error page). `wordingLeading` (catalogue.ts) leaves
out links to what is not in the shop. With no links of the owner's, Page not found lists the usual ones
(`notFoundLinks`), which the screen starts from.
Saved at once, without a draft. What each page does, its buttons among them, stays in code.

## Home page and collections (Site, Home page and Site, Collections)

**On the shop.** The words, photographs, picks and sections of the home page and the collections are the
published documents, read through `getDocument` with their facts filled in; everything else on those
pages stays catalogue content (categories and counts, New in, the fabrics, prices, the grid and its
filters).

| Route | Reads | Notes |
|---|---|---|
| `/` (`(shop)/page.tsx`, drawn by `HomeView.tsx`; `/men` answers 308 to it) | `getDocument('home.men')`, `getSettings()`; `homePicks(side, home, scope)` (src/server/site/home.ts) | Static shell (every read cached; nothing reads the request). The title and description for search engines are Store details' (`homeMetadata` with `storeWording(settings)`); the share image is the brand's. `HomeView` (the first screen, then the sections of `HomeSections.tsx` in the owner's order) is shared with the staff preview. |
| `/{side}/{category}`, New in, Sale (`[category]/page.tsx`, drawn by `CollectionView.tsx`) | `getDocument('collections')`: `collectionIntroduction`, `lookRowFor`, `emptyCollection` (src/content/collections.ts, each taking the words given) | The introduction of any collection by its key (`collectionKey(side, kind, slug)`: "men/denim-shirts", "men/new-in", "men/sale"; a category without one shows its catalogue description); one shop-the-look row per collection; the empty-collection words (no fittings tile: a short last row stays short). `CollectionView` is shared with the staff preview. |

**What the documents hold** (schemas in src/lib/site/content.ts, starting values from
src/content/campaign.ts and collections.ts):

- `home.men` (and the dormant `home.women`): `title`, `description`; `hero` and `phoneHero` (library photographs with
  width, height and their crop `position`, "50% 60%"; the description, `hero.alt`, serves both); `heroTitle` (the italic line); `look`
  (product addresses, up to four, none allowed; the starting look is empty, since the drawn cuff's
  green thread is not sewn on the shirts yet, STITCHFORD.md §2.7); `headline.text` and `headline.chalk` (the marked
  word: one of the headline's words as written, `chalkProblem`, or none); `intro` and `introOneSide`;
  `primary`, `secondary` and `secondaryOneSide` (links); `label` (the neck label above the headline,
  "Made in India"; left out, as before it was editable, it names the season; empty, there is none).
  Of the first screen only `hero`, `phoneHero` and `headline.text` are needed: any other part may be
  empty and is then not drawn. `words`: the headings and links the page writes itself, each only where
  the owner wrote their own (`HOME_WORDS` in src/lib/site/home.ts lists them with the page's words;
  the counts in brackets are the shop's). `categoryFeature`, beside Shop by category: `show`
  (`product`, also when left out: `slug`, `position`; `photo`: `photo`, `caption`, `link`; `none`);
  `categoryList` (`counts`, and `leftOut`: categories left out of this section only; left out: every
  category with its count);
  `fabric` (the fabric story's fabric, an address of Catalogue, Fabrics; left out, or with no shirt
  on sale in it, the first fabric with one, `fabricStoryFor`); `journal` (story addresses, up to
  four, in order; empty: the newest) and `journalCount` (how many show, 1 to 4; left out, four). The gifting band's `gifts` went with the band
  (STITCHFORD.md §8): a value stored with them parses and drops them.
  `newIn` (`shown`; `picks`, up to six products shown first; `count`, 3 or 6; left out, the three
  newest). `making` (Why choose us, DESIGN.md §7: `title` and one to
  three `facts`, each a `title` and `text`, all in the house face; `beside`: `drawing` (also when left
  out), `photo` with its `photo`, or `none`; left out, `makingBandWith` in src/content/campaign.ts) and
  `services` (`title`; `rows`, up to four, each a `name`, a `text` and the address it opens, `href`,
  if any; `assistance`, help with size: `shown`, `text`, `whatsappLink` (the words of the link to the
  store's WhatsApp address, empty for none); the delivery rule is `{{deliveryCharges}}` and the days
  `{{returnDays}}`; left out, `servicesWith` in src/content/campaign.ts). Services were first stored
  with a fixed `delivery` and `returns` row beside `sentence` and `whatsappLink`: the schema and the
  editor read such a value as a list (`servicesAsRows` in src/lib/site/home-defaults.ts). The gifting band, the atelier band, the fitting link and
  the alterations and repairs rows went with what they offered (STITCHFORD.md §8): a value stored with
  them parses, drops them and is saved again without them.
- `home.men`, `sections`: everything below the first screen, one list in the page's order, each with
  its `type` and `shown`. The shop's own (`BUILT_IN_SECTIONS`: `categories`, `fabric`, `making`,
  `services`, `journal`) are there once each and hold only their place: their words and picks are the
  fields above. `homeSections(sections)` (src/lib/site/home.ts) is what the shop and the office read:
  left out, the shop's own order, all shown; one of the shop's own missing from the list follows the
  others, shown. Up to eight more (`ADDED_SECTIONS_MAX`) are added by staff, their words in the list:
  `words` (Photograph and text: `heading`, `text`, the links `primary` and `secondary`, `button` (the
  first link drawn as one), `photo` with its crop, `place` of the photograph (`left`, `right`,
  `above`), `ground` (`page`, or `dark`: the dark green)) and `items` (Row of products: `heading`, `text`,
  `link`, and `from`: `picked` with three to six `products`, or `category` with `category` and
  `count` (3, 4 or 6) of its newest).
- `home.bands` is no longer a document: Why choose us and Services had it to themselves before the home
  page held them. Its row and versions stay in a database that has them. `withEarlierBands` (stored.ts)
  gives a home page stored without them the words published there, on the shop and in the office, until
  it is next saved; drizzle/0018_home_page.sql moves them across, with any draft.
- `collections`: `introductions` (by collection key), `lookRows` (side, collection, eyebrow, title,
  caption, `productSlugs` (one to four), image; one row per collection), `empty` (the heading, each
  side's sentence around a category's name, the one-side sentence of SIDES.md §6, New in's line, the
  Sale's heading and line; `emptyWordsOf` gives the starting words for a value stored before it),
  and, by collection key and all optional, `sorts` (what the collection opens with), `search` (title
  and description) and `pictures` (the menu panel's and the shared picture); `filtersLeftOut` (the
  filters the shop does not use) and `soldOutLast` (false: sold-out items keep their place; left out,
  they are shown last wherever the shop orders products itself: `runListing`, `listProducts` and
  `searchProducts`; products chosen by address keep the order they were chosen in). A look
  row may carry `crop`, `shown` (false keeps its words) and `after` (the first, second or third row).
- `fabrics.index`: `shown` (the whole Fabrics section), the title, the introduction, the closing line
  and the search description of /fabrics.
  The fittings tile (`fittingsTile`, `fittingsTileHiddenIn`) went with the fittings: a value stored
  with it parses and drops it.

Every check before saving applies (schema limits, facts, links, alt
text, the description's 160 characters); besides: each product address must be a
product's (`shopProductSlugs()`); one archived or made a draft since is noted, not refused
(`offShopProducts()`): the shop leaves it out, and the rest of the words still save; each journal pick
must be a published story (copy check kind `story`), a row of items' category must exist (kind
`category`), a
piece or story only once, one look row per collection, and the word with the running stitch
(stored as `headline.chalk`) must be one of the headline's words. Problems come back by path (`look.1`, `journal.0`, `headline.chalk`,
`lookRows.2.productSlugs.0`).

**New in is newest first everywhere** (the home page, the header's panels, the search dialog and page,
and the New in page's own order): by the day a product was first offered, `firstOffered` in
src/server/catalog.ts, the start of its first price on record (`product_prices`), or, for one never
offered, the day it was entered. It is read to the minute, so products first offered together (a
category shown, the starting catalogue) keep the catalogue's order. `listProducts({ isNew: true })`
takes this order unless another is asked for.

**"Shown", in one function each** (src/lib/site/shown.ts, pure): `isProductShown(product, scope)`
(today: status `active`, so neither a draft nor archived) and `isStoryShown(story, scope)` (today:
published). Every pick goes through them: on the shop `shownProductSlugs()` (cached, tags `catalog`
and `site:settings`), `shownStories()` and `shownAddresses()` (src/server/site/shown.ts), and in the
office the editors' loaders (`loadHomeEditor`, `loadCollectionEditor`, `journalBandChoices`), which
mark a pick that is not shown. Both follow the sellable rule of spec/SIDES.md §2.4 (a product whose
side is closed, a story for a closed side only, are not shown) and every pick below follows;
`addressShown` (src/lib/site/home.ts) leaves out the closed side's addresses for links (§12.5).

**Stand-ins and layouts by count** (src/lib/site/home.ts, pure and unit tested; spec/SIDES.md §5,
§5.1, §5.2, §5.4, §6), worked out by `homePicks()` for the shop and the preview alike:

| Pick or band | When it is not shown, or holds fewer | Function |
|---|---|---|
| The look | pieces not shown leave it; one left: "Shop the Oxford Shirt"; none: the caption stands alone. The caption's model line comes from the first piece shown | `shownPicks`, `heroModelLine` |
| The primary button | "Shop new arrivals" to the side's New in, or while that is hidden or empty the next best place (`shopLink`), so the page keeps its one filled button; none when the owner wrote none. A link to an empty New in is treated as one to a page not shown | `primaryLink`, `homePicks` |
| The secondary link | left out (the button stands alone); with one side open, the one-side link when written | `secondaryLink` |
| The photograph beside Shop by category | the newest piece shown in the first category of the index that holds one, cropped at the centre; with none, or when the owner chose no photograph, the index takes the full width. A library photograph's link to somewhere not shown is left out | `homePicks` (`categoryPicture`) |
| Shop by fabric | 4 or more: as built; 2 or 3: the heading and a note in the columns the swatches leave from 768 px; 1: the same, the note beside the swatch on phones | `fabricsForm`, `FABRICS_NOTE` |
| The sections | hidden ones, a row of products with none left (or whose category is hidden) and Shop by category with no category to show are left out; a link of an added section to somewhere not shown is left out | `homePicks` (`sections`) |
| A row of products | no row is left part empty at any width: phones show pairs, tablets pairs or threes, computers three, four, five or two threes; one or two left stand beside the heading, as a short New in does | `itemsRowForm` |
| New in | the owner's products shown, in order, then the newest until it holds its count | `newInItems` |
| New in with more than three products | across the page under the photograph: one row of four, five or six on computers, pairs or threes on tablets, pairs on phones | `itemsRowForm`, `.heroAlone > .newIn` |
| New in hidden, nothing new, or across the page | the words stand in the middle of the picture's height | `.heroAlone` (home.module.css) |
| Services | one column for each row and size assistance on computers (up to five), two by two on tablets from four; a row whose page is not shown stands without its link | `homePicks` (`sections`), `.servicesList` |
| The journal section | chosen stories shown, in order (one not shown is skipped, so the next leads), topped up with the newest to `journalCount`; none chosen: this side's newest leads, then the next newest; one story alone takes the band's width beside its words from 1080 px. While one side sells, every kicker is the story's category | `journalBand` |
| A collection's look row | pieces not shown leave it; none left: no row, the grid runs on; the model line from the pieces left | `LookRow` with `shownPicks`, `lookModelLine` |
| An empty category | the one-side sentence while the shop sells only its side ("There are currently no linen shirts available. Please check back soon, or explore our other collections.") | `emptyCollection` |

The paragraph and second link take their "Wording for one side" through `oneSide(…, scopeOf(settings.sides).state)`;
with both sides open everything reads as stored.

**Office screens** (content.view to read, content.edit to change; drafts through the engine with
`saveDocumentAction`, `publishDocumentAction`, `discardDocumentDraftAction`, `restoreDocumentAction`:
no new actions were needed):

| Screen | What it does |
|---|---|
| `/admin/site/home` (`HomeEditor`) | Everything on the home page, one form with one draft and one history, in the order the shop shows it. The first screen: the main photograph and the phone's (PhotoPicker, `CropPicker` with the frames it is shown in, "Use the same photograph on phones"), its caption, Shop the look (ProductPicker); the label above the headline; the headline, its underlined word chosen from the headline's words (`ChalkChoice`, refused when the word has gone) with the headline drawn as the shop marks it, the paragraph and its one-side version, the button and second link (LinkField) and its one-side version (`OneSideDisclosure`); New in, shown or hidden, three or six, the newest or chosen products first. Every heading and link the page writes itself is a field beside what it heads, its standard words as the placeholder (`HomeWordField`). Then Sections (`SectionsList`): every section with its switch, Up and Down, opened to its fields (`section-fields.tsx`), and Add section (Photograph and text, Row of products), which can be removed again, with Undo. A section with a problem opens itself. Then where the title and description for search engines are changed (Settings, Store details). FactsMenu and CopyNotes; DraftBar with Preview; VersionHistory |
| `/admin/site/home/men`, `/admin/site/home/bands` | Lead to `/admin/site/home`, which took their place |
| `/admin/site/collections` | Every collection of each side (its categories from the database, hidden ones marked, then New in, Sale and All products) with its introduction's first words and whether it has a look row; what a waiting draft changes; the shared words (the filters, where sold-out items stand, what an empty collection says) |
| `/admin/site/collections/[side]/[slug]` (`CollectionName`, `CollectionVisibility`, `SalePrices`, `CollectionProducts`, `CollectionEditor`) | One collection. New in, Sale and All products first have their name and Show or Hide; Sale lists its products with today's price, the end and any sale to come, with End the sale. Then Products, in shop order, with First, Up, Down and, in a longer list, Move to, a position to move to in one step (src/server/admin/site/collections.ts); New in also has Remove from New in beside each product, with its badge. A hand-picked collection has its products and their order in one form instead (`PickedProducts`), Change address beside its address, and Remove. Then its words: its introduction (links allowed), its opening order, its picture and search words (the automatic ones shown beside the fields), its Shop the look section (add, remove; eyebrow, title, caption, pieces, photograph, what shows now), and its empty words as the shop would say them. The collection words are one document, so the draft is shared: the editor names the other collections whose changes wait in it, and problems that belong to another collection (a piece taken off the shop) are listed with where to change them (`problemsElsewhere`) |
| `/admin/site/collections/shared` (`SharedEditor`, "Filters and empty collections") | A tick for each filter, the switch "Show sold-out items last" (on to start with), and the empty-collection words (with each side's one-side sentence) |
| `/admin/site/fabrics` ("Fabrics page") | The switch of the Fabrics section, and the words of /fabrics (`fabrics.index`, no drafts) |
| `/admin/preview/home/men`, `/admin/preview/collections/[side]/[slug]` (`?from=shared`) | The shop's `HomeView` and `CollectionView` with the draft, facts from `readStoredSettings()`, shown as the shop sells now |

The editors are fed by src/server/admin/site/home-editors.ts: `loadHomeEditor(side)`,
`loadCollectionsOverview()`, `loadCollectionEditor(side, slug)`,
`loadCollectionsSharedEditor()`, `officeCollections()`, `journalBandChoices()`; a value stored
before a field existed is opened with what the shop shows in its place (`homeWithDefaults`
in src/lib/site/home-defaults.ts, `collectionsWithDefaults`), so saving it changes nothing on the shop.
`collectionsChanged(a, b)` says which collections a draft changes, part by part
(src/lib/site/collection-parts.ts; compared by value: the database keeps an object's keys in its own
order, so never compare stored documents as JSON text).
Shared pieces: `Part`, `OneSideDisclosure`, `ChalkChoice`, `HeadlinePreview`,
`JournalPicks` (site/home/parts.tsx); `CropPicker` (src/ui/admin).

**Publishing shows at once: the route's shared shell.** A route with `generateStaticParams` has,
besides each page (/men/oxford-shirts, /men/denim-shirts), one shell Next.js shares between its
addresses (/men/[category]). When a publish expires a page's tag, the next visit finds that page
gone from the cache and, with Partial Prefetching on, is answered from the shared shell while the
page is rebuilt behind it; the shell keeps the cached reads of the build (its "resume data"), and
those are dropped only for tags expired in the same request. So a shell without the document's tag
stays valid and the first visit after a publish shows the words of before (the second the new
ones). The announcement never showed this because `site:settings` is read by the layout, so every
shell carries it. The fix is at the source: the pages read their words **together with the address**
(`Promise.all([params, …])`), not after it, so the shells carry the tags too:
`/men/[category]` carries `site:doc:collections`; the home page carries `site:doc:home.men`
and `site:stories` (`homeContent()` in src/server/site/home.ts reads the home document and the
stories shown). The written
pages and stories follow the same rule: `/help/[slug]`, `/legal/[slug]` and `/about/[slug]` read
`listPages()` with the address and find their page in it, so their shells carry `site:pages`;
`/journal/[slug]` reads `listStories()` with it, so its shell carries `site:stories` (read after the
address, the first visit after an edit showed the words of the build on some of these pages and not
others, by chance). Publishing then expires the shell as well and the first visit is rendered with
the new words. Check a route's
shells in the build (`.next/server/app/<route>/[param].meta`, header `x-next-cache-tags`); a new read
of site content on these pages goes into the same `Promise.all`. Seen on a production build only
(the development server renders every request); `tests/e2e/site-chome.spec.ts` keeps the office page
from prefetching the shop (`keepOfficeOffShop`) so the shop's visit after Publish is the first, and
`tests/e2e/site-cpages.spec.ts` does the same for a legal page and a story.

## Catalogue lists, appearance and newsletter (Catalogue: Categories, Fabrics, Size guide; Settings, Appearance; Shop, Newsletter)

**Data** (migration drizzle/0007_catalogue_lists.sql): `categories.version`, `updated_at`,
`updated_by` (the version a form was opened at is checked, as for documents); `fabrics.swatch_width`,
`swatch_height` (an uploaded swatch's size; a built-in one's is in src/data/images.json),
`swatch_alt` (null reads "Oxford cotton, close up", as the shop always said), `one_side` (`FabricOneSide`:
"Wording for one side" for "Used for" and the description, SIDES.md §9, §12.2), `version`,
`updated_at`, `updated_by`; an index on `newsletter_subscribers.consent_at`. The migration also
gives Irish linen its Men-only "Used for" ("Shirts", SIDES.md §9), as the seed does
(src/server/data/catalogue.ts). Audit entities: `category` (id), `fabric` (address), `subscriber`
(the masked address, or `list` for a download).

**On the shop** (every read cached in the static shell):

| Read | What follows the office |
|---|---|
| `getCategory(side, slug)`, `getCategories(side)` (src/server/catalog.ts, tag `catalog`) | A hidden category is left out: its collection answers 404 (`getCollection` returns null), and it leaves Shop by category, the mega menu's category panels, search's category columns and the sitemap. Order is `sort` then id. Its products leave the shop with it, still published (STITCHFORD.md §4.6). The office's previews still draw them (`withHidden`, src/lib/sides.ts); `getProduct()` gives `category.shown`, so their breadcrumb (`productCrumbs`) leaves the hidden collection out instead of linking to a 404. |
| `readCollectionSlugs()` (src/server/listing-paths.ts, uncached) | The proxy's collections list leaves hidden categories out, so their addresses answer a real 404 at once; a category added answers 200 at once (the collection page renders on its first visit: `generateStaticParams` lists the categories at build time, dynamic params do the rest). |
| `getSettings()` | The menus without any link to a hidden category's collection (`menusLeading`, src/lib/site/catalogue.ts); the stored menus keep the links, so showing it again brings them back. |
| `getFabrics()` (tags `catalog`, `site:settings`) | Order, words, swatch (built-in or from the library, with its size and description) and "Used for" and the description in the wording for the sides open now (`fabricWording`; as stored with both open). /fabrics, /fabrics/[slug] (a fabric added renders on its first visit), Shop by fabric, the mega menu and search read it. With no fabric shown, /fabrics says so (`EmptyView`) in place of its introduction and closing line, leads on through `shopLink()` and is kept out of search engines. |
| `readEditorialPathsWithSides()` | Each fabric page with the side of all its active products (Oxford cotton: men; a fabric with nothing on sale, and a fabric with pieces on both sides: null), so the proxy answers a fabric only a closed side uses with the closed-side page. |
| `getSizeCharts()` | The size guide page (`sizeChart` sections) and, through the product page (`SizeHelp.charts`), the size guide drawer, its size finder and the lines under the size buttons (`conversionLine`, `sizeRangeLine`, `usualSizeOptions`, `sizeGuideTable` take the charts), the sizes declared in Product details (`sizesDeclaration`), and the size's name in the bag, the wishlist and the exchange form (`sizeLabel`, `indianSize`): an order keeps the name it was placed with (`order_lines.size_label`). (`STARTING_BODY_CHARTS` for the styleguide and tests). The product page reads them together with its address (`Promise.all([params, getSizeCharts()])`), so the shared shell `/products/[slug]` carries `site:doc:size-charts` and the drawer shows a saved chart on the first visit after it (read after the address, the first visit drew the old chart; see "Publishing shows at once: the route's shared shell" above). |
| Root layout (src/app/layout.tsx) | `appearanceStyle(settings.appearance, getDyeBook())` on `<html style>`: only the named colours, house face and wordmark spacing that differ from tokens.css, so the starting appearance sets nothing (no `style` attribute) and every page is exactly as before. `generateViewport` gives `themeColor` the page background (`themeColourOf`). |

**The appearance, how it works.** `getDyeBook()` (src/server/site/dye-book.ts) reads tokens.css
itself once per process (`dyeBookFrom`: each named colour, which named colour each role uses, the
wordmark's spacing), so tokens.css stays the one place colours are written; the file is traced into
the server build. If it cannot be read the shop shows tokens.css as built and the office refuses to
save a palette it cannot check. A journal story's background colour is light in every palette: where
the shop's words could not be read on it (a dark look), the story is shown on the page background, and
Appearance and the story's editor say so (`storyGroundsLeftOut`, `getStoryGroundsLeftOut`). The drawings of
products are files in ink of their own: where that ink could not be seen on the paper chosen,
`appearanceStyle` sets `--drawing-paper`, the light paper they were drawn for. Printed, every page stands
on white paper: where the ink chosen could not be read there, the layout adds `paperStyle`, which gives a
printed page the colours of tokens.css. tokens.css declares its tokens on `:root, [data-palette]`: the
office's frame carries `data-palette="office"` and so keeps the starting palette and face whatever
the shop's, and a staff preview (`PreviewFrame`) and the editor's preview panel carry
`data-palette` with the shop's values. The house face is `--font-house-face`, which the layout points
at `--font-house-<key>`; the five faces (`HOUSE_FACES`, src/theme/faces.ts) are loaded with
next/font: Albert Sans in src/theme/fonts.ts (preloaded), the four serifs of the Reskin board in
src/theme/house-faces.ts (never preloaded; the browser fetches one only when a page uses it). The
root layout imports house-faces.ts **after** globals.css on purpose: Turbopack merges stylesheets by
import order, and with the other faces imported beside the starting one the shop's globals.css moved
behind a chunk of component styles, so a rule of the same weight in globals.css (the focus ring)
began to win over a component's (the search field drew a second ring). Imported last, they leave
every stylesheet the shop had in its place; check the shop's pages again after adding a face.

The named colours are Stitchford's (oxford, poplin, sky, ink, graphite, pencil, madras green, bengal
red, sprig, marker paper and the dark-ground set; `NAMED_COLOURS`, src/lib/site/settings.ts, the
same names as tokens.css). A stored appearance that names colours the code no longer has (a database
from before the rename) fails its checks, so the shop shows tokens.css's palette until staff save
one; `npm run db:seed` stores the new names. The wordmark's spacing (`wordmarkTracking`) spaces only a
wordmark set as text; the drawn wordmark keeps its own.

The engine refuses a palette that fails a pair of DESIGN.md §4.3 (`appearanceProblems`, the check of
tests/unit/theme.test.ts) on saving and on restoring (`documentRefusal` in
src/server/admin/site/documents.ts), each pair said beside the colour that was changed: "Muted text
on the page background is too faint to read: 3.9 to 1, it needs 4.5 to 1."

**Size charts, measurements of the shop's own.** Each chart keeps its own columns (the size finder
and the size lines read them) and may take up to three more (`extra.<chart>`: a name and cm or in;
each row's numbers in `more`), checked by name (not one of the chart's own, not twice) and number
(one for every size, within reason). The size guide page adds them after the shirt chart's columns,
with the unit beside the name ("Collar (cm)"), the drawer after the body measurements, in the unit
chosen. The starting chart has none.

**Size charts the owner adds** (`added` in the document; `AddedChart`, src/lib/size-chart.ts). Another
garment's chart has a key that never changes (`chart:4f0c91ab`), a name, up to six measurements named
by the owner (cm, in or no unit), a row for each size (a number or a range), a drawing (the shirt laid
flat, or none) and how to measure. Its key is a `SizeSystem`, so it is chosen where the shop's own are:
a category's New products and a product's Size and fit (`sizeSystemOptions`). The drawer, the line
under the sizes, the sizes a new product starts with and the size finder (only while the sizes are
letters or numbers in order) read it; the bag and orders write "Size M". The size guide page shows
each chart that a product on the shop uses, after its own (`withChartsInUse`), and the T-shirt chart
too when something else is sized by it while T-shirts are hidden. A chart chosen on any product or
category cannot be removed, nor lost by restoring an earlier version (`removedChartProblem`,
src/server/admin/size-charts.ts).

**New in, Sale and All products** (table `collections`, one row for each that the owner has changed; read
through `getStandingCollections()`, src/server/standing-collections.ts): a name, shown or hidden, and
whether the owner has put its products in order. Without a row, New in and Sale are shown and All
products (`/men/all`, every product with a Category filter) is hidden. A hidden one is off the shop as a
hidden category is: its page answers 404 and its links leave the menus, the home page, search, the
bag, the pages and the sitemap (`openAddresses`). A hidden or an empty New in is never where the shop itself
sends a customer (`shopLink`, src/server/standing-collections.ts). Renaming follows into every link that read the
old name (below).

**The order of products**: one order for a product, `products.sort`, which every category, All products
and search read; a new product or a copy starts first. New in is newest first and Sale largest
reduction first until the owner moves a product there; its own order is then kept in
`collection_products` (a product that joins later comes first) until Use the automatic order. Moving
a product shares out the places of the products shown now: the ones that are not, unpublished or in a
hidden category, keep theirs in every collection and come back to them.

**Hand-picked collections** (`collections.picked`, src/server/admin/site/picked-collections.ts): an
address, a name, an introduction and products chosen in order (`collection_products`). `getCategories()`
lists the shown ones after the categories, so the menus, the link picker, search, Shop by category and
the sitemap know them; a product keeps its one category for its breadcrumb, size chart and HSN code, and
one that is not on the shop does not appear in them.

**Filters** (src/lib/listing.ts): the price bands are worked out from the prices in the collection (two
to four, on round amounts); a filter with one choice is not shown; the Colour filter groups colours by
`product_colours.family` when the owner gives one.

**One check of links** (`openAddresses()`, src/server/open-addresses.ts, with `leadsSomewhere(href, open)`
in src/lib/site/links.ts): the menus, footer, announcement, home page, standard wording, collection
introductions, pages and stories all leave out a link to an address the shop does not answer now (a
hidden product, category or fabric, a page not published); the words stay, and the link comes back
with the page. **Renaming** a category or a collection renames every link that read the old name, on
the shop and in waiting drafts, and leaves the rest of the text as it was typed (`renameLinks`, src/server/admin/site/renamed-links.ts, through
`rewriteContent`, so each changed page, story and document keeps the version before), and the message
names the places, and those where a text has no room for the new name and keeps the old one.
**Showing** one says which menu links customers find, and, while no menu links to it,
where to add one (`linksFound`, src/server/admin/site/menu-links.ts); a collection's own screen says so
at any time (`linksSentence`, beside it). **History** of a category, fabric
or collection shows each name and text from … to …, with Restore (src/lib/site/word-history.ts,
src/server/admin/site/word-history.ts).

**A fabric** may be hidden (`fabrics.hidden`: its page answers 404, its links and swatches go, its
products stay), knitted ("Made in" in place of "Woven in") and have search words of its own. The
section as a whole is `fabrics.index.shown` (src/server/fabric-places.ts). One that is off the shop with
the section, or with the categories of its products, reads Hidden in the office, and showing it says when
customers will see it (`fabricWaits`, src/server/admin/site/fabrics.ts).

**The percentage off** (Settings, Policies, `percentOffShown`, off to start with): `<Price>` adds "14% off"
after a "was" price, in whole percents rounded down, wherever `ShopChoicesProvider` says so
(src/server/shop-choices.ts). The office's own tables never show it.

**Reviews** (Settings, Policies, `reviewsOn`): off, `ratingShown()` (src/server/catalog.ts) gives every
card, page and structured data no rating, the product page no Reviews, and the order page no Write a
review, and the terms of sale leave out their section (`offered: 'reviews'`). The office keeps them all, so the
privacy policy speaks of them either way.

**Office** (src/server/admin/site/categories.ts, fabrics.ts; src/server/admin/newsletter.ts; every
function checks the permission itself, writes in one transaction with its audit entry, then expires
the tags and path lists):

| Function | Permission | What it does |
|---|---|---|
| `listOfficeCategories()`, `getOfficeCategory(id)`, `categoryLinks(category)`, `linksOfCategories(categories)` | content.view | Every category by side and order, with its products (any status) and items on sale; where its collection is linked from |
| `addCategory(actor, input)` | content.edit | Name, address (`categoryAddressProblem`: its form, New in and Sale, an address the side has, hidden ones included; one addition at a time), description, what one item is called (`itemName`), shown or hidden; the words the collections still hold for that address, those of the starting content, are removed (`wordsWithout`), so the owner's description is shown; "Add to the menu" saves the side's menu through the engine (`settings.menus`, versioned and audited; `menuWithCategory` puts it after the side's last category link). Expires `catalog`, `site:categories`, the proxy's `collections` |
| `updateCategory(actor, id, input, newProduct, version)` | content.edit | Rename, describe, search words, what one item is called (`item_name`, read by `itemWord()` in src/lib/product-page.ts), and what a new product in it starts with (`new_product`, read by `newProductValues()` in src/lib/admin-products.ts; null leaves it); a menu link that read the old name follows; a stale form is refused with who saved |
| `setCategoryHidden(actor, id, hidden)` | content.edit | Hide or show (no version: pressing twice does no harm) |
| `addCategoryLink(actor, id, 'menu' \| 'footer')` | content.edit | Ready for the shop: adds its link to the menu (`menuWithCategory`) or the footer (`footerWithLink`: beside its other collections, else in a column named Shop, first), once; through `addMenuLink` |
| `moveCategory(actor, id, 'up' \| 'down')` | content.edit | Within its side; the side keeps the places in the shared order it had |
| `removeCategory(actor, id, version)` | content.edit | Refused while products use it ("Oxford shirts cannot be removed: 2 products are in it…", counted again inside the transaction under the category's lock) or a page, story or the home page links to it or shows a row of its items; its menu links go with it |
| `listOfficeFabrics()`, `getOfficeFabric(id)`, `fabricFormValue(fabric)` | content.view | Every fabric in order with the products made in it |
| `addFabric`, `updateFabric(…, version)`, `moveFabric`, `removeFabric(…, version)` | content.edit | `fabricSchema` (name, origin, weight, description, used for, swatch with its description, wording for one side) and the copy checks; the address checked (`fabricAddressProblem`); removal refused while a product is made in it (naming them) or a page links to it; expires `catalog` and the proxy's `editorial`. A change of its name, origin or weight answers with `productsToCheck`, as products state their own fabric line and fabric details |
| `photographUsage()` (usage.ts) | | Counts each fabric's swatch ("Oxford cotton (fabric swatch)"), so the library says where and refuses to remove it |
| `listSubscribers(filter)`, `subscriberCounts()`, `exportSubscribers(filter)` | newsletter.manage (the screen and route check) | Search by part of the address and by the day they signed up (India), who receives it, who left, everyone; counts (receive it, last 30 days, left) |
| `addSubscriber(actor, input)`, `recordLeavers(actor, text)` | newsletter.manage | Adds a person with how they agreed (`CONSENT_WAYS`); marks one address, or a pasted list, as unsubscribed and keeps the date. A subscriber leaves by the signed link in the download too (`/unsubscribe/<link>`, src/server/newsletter.ts): one button, no sign-in. Joining again clears the date, and only its owner can ask for that: at checkout, in an account that signs in with the address, or through Add a subscriber (`subscribe`, `theirs`); the footer's form and an account where the address was only typed leave it unsubscribed. What an account does to the list (its switch, the tick at checkout, a changed address, also by staff) is one function, `setAccountNewsletter` |
| `removeSubscriber(actor, email)` | newsletter.manage | Deletes the address, audited masked ("pr•••@example.in") |

**Actions** (each checks the permission, then the function checks again; results are `SiteResult`
or `AdminResult`): src/app/actions/admin/site/categories.ts `addCategoryAction` (`side`, `name`,
`slug`, `description`, `itemName`, `shown`, `addToMenu`; the result carries `id` and `path`),
`updateCategoryAction`, `setCategoryHiddenAction`, `moveCategoryAction`, `removeCategoryAction`;
src/app/actions/admin/site/fabrics.ts `addFabricAction` (`value` as JSON with `slug`),
`updateFabricAction`, `moveFabricAction`, `removeFabricAction`; src/app/actions/admin/newsletter.ts
`removeSubscriberAction`. The size charts and the appearance are documents: `saveDocumentAction`
and `restoreDocumentAction` with `size-charts` (content.edit) and `settings.appearance`
(settings.edit). The export is a route handler, `GET /admin/newsletter/export` (?q, from, to, state as
on the list): 401 signed out, 403 without newsletter.manage, a CSV file (`subscribersCsv`: a cell
that starts with =, +, -, @, a tab or a return is kept as text with an apostrophe), never cached, each
download in the audit log.

**Screens:**

| Screen | Who | What it holds |
|---|---|---|
| `/admin/categories` | everyone reads; managers and owners change | The categories (the men's), each with its address, whether it is visible and its items, Up and Down; Add category |
| `/admin/categories/new` | managers and owners | Name, address (created from the name, checked as typed, fixed once added), description, product type (what one item is called), "Show in the shop", "Add to the menu"; every category is the men's |
| `/admin/categories/[id]` | as above | Name and description (Save in the bar, conflict notice); the address; Visibility (Hide from the shop, asked first, saying what happens and which pages link to it in their words; Show in the shop; while it is hidden, a note naming the pages, stories and home page whose words still link to it, each linked to its editor, as those links are not shown until the category is); its products, linked to Products filtered by it; Remove (asked first; or why not, with the link to move its products); its changes. The product editor's category list and the Products filter mark a hidden category “(hidden from the shop)” (`productFormOptions()` carries `hidden`). |
| `/admin/fabrics`, `/admin/fabrics/new`, `/admin/fabrics/[id]` | as above | The list with swatches and Up and Down; `FabricEditor`: name and address, origin, weight, description, used for, the swatch (`PhotoPicker`, upload in place) with its description, "Replacement text"; the products made in it; Remove (asked first, or why not); its changes |
| `/admin/size-guide` | as above | `SizeChartsEditor`: each chart a table (on phones each size a group of labelled cells), a size added, moved or removed (Undo), measurements of the shop's own added, named, measured in cm or in, removed (Undo); every cell checked as it is left, the problem beside it; versions with Restore |
| `/admin/settings/appearance` | everyone reads; owners change | `AppearanceEditor`: the colours in five groups, each a swatch, its name, where it shows in the shop's words (`ROLE_WORDS`), a colour input and its code to type (`colourCode`, with or without #); Buttons is the ink until it has a colour of its own, and the words on filled buttons are the light surface or the ink, whichever reads better (`appearanceStyle`); "Restore default …" and "Restore default colours"; the contrast check of every pair, live (`CONTRAST_PAIRS` in src/lib/site/contrast.ts: text 4.5 to 1 and borders 3 to 1 on each ground they are drawn on; a filled button is measured by how far its colour looks from what is behind it, `colourDifference`, so a yellow passes and a pale grey does not); the house typeface, each face shown in itself; the wordmark's spacing; a preview of the shop's parts in the edited palette (sticky from 1080 px); versions with Restore |
| `/admin/newsletter` | managers and owners (assistants are sent to the no-access page) | Counts, Download (the list as filtered), search by address and dates, who receives it, who left; Remove, asked first; the empty state |

**The fabric pages by count** (SIDES.md §9, decision 30; `fabricIndexForm`, `fabricIndexSizes`,
`otherFabrics`, `otherFabricsForm`): /fabrics from 1080 px takes the three, four or five columns that
leave its last row fullest (five fabrics in one row from 768 px; six, with the T-shirts' jersey shown,
in two rows of three), and puts one or two in the first columns of a three-column grid with the closing
line beside them; "Other fabrics" on a fabric's page shows four at most, those that follow it, in one
row from 768 px, and takes the short form (heading, note and "All fabrics (n)" in the columns the
swatches leave) for one to three. A fabric's page gives the number of products made in it and shows
twelve of them at a time, with the tape measure and Load more, as a collection does; the first twelve
are part of the static shell.

## Starting content and loading

`startingDocument(key)`, `startingPages()`, `startingStories()`, `startingSiteSettings()` build every
value from src/theme and src/content with **token facts** (`tokenFacts`), so what is stored says
`{{returnDays}}` where the page says 30. The menus store the WhatsApp link and the store's name as
facts. The appearance's starting colours are read from tokens.css by the loader.

`loadStartingContent(db, { reset })`: `npm run db:seed` resets every document, page, story and
version to the starting content (the seed empties the whole database first, so it refuses to run
where NODE_ENV=production or VERCEL is set unless given `--force`); `scripts/setup-db.ts` (every
deployment, Vercel included) adds only what is missing (a document key with no row; the pages and
stories once, when there are no pages), independently of the catalogue, so a live database that
already has products gets its content on the next deployment and nothing staff changed is
overwritten. Each value loaded is version 1, "Starting content", in the history.

**What nobody has changed in the office follows the code** (`followStartingContent` in follow.ts, run
next by scripts/setup-db.ts). A document, page or story still at version 1 with no editor and no
draft takes the starting content of the version deployed, with its first version in the history; so
do the words of a category or fabric at version 1, and those of a product of the starting catalogue
whose details and photographs the office's log has never seen changed. Whether a category is shown,
addresses, order, prices and stock are never touched, and nothing is added or removed. One save in
the office, even of the same words, and the part is the owner's for good. A database a newer version
has prepared (its migrations are ahead of the build's) is left alone. So a correction to the
starting words needs no migration; one to a value staff may have saved still does.

**Deployments never delete anything.** `scripts/setup-db.ts` loads the sample catalogue and
customers (the seed, with `--force`) only into a brand-new database: no product, staff account,
customer, order, newsletter subscriber, document, page or library photograph at all. A first
deployment with `SEED_SAMPLE_DATA=false` starts with an empty catalogue, and every later one leaves
it so, whatever the variable says (its owner and site content mean the database is not new). Each
run also stores the starting seller and return window with any order that has none
(`backfillOrderSellers`, "What an order keeps" above). tests/integration/setup-db.test.ts proves it.

## Where each value lives (the inventory)

| store.ts / src/content | Edited in | Notes |
|---|---|---|
| `name`, `wordmark`, `logo`, `logoDark`, `icon`, `sharePicture`, `description`, `titleLine`, `oneSide` (the description and title words while one side is open), `season`, `office.name` | Settings, Store details | |
| `legalName`, `registeredOffice`, `gstin`, `cin` (starts empty), `upiPayee`, `clientServices` (customer care: phone, email, hours), `whatsapp` (starts on, on the telephone number), `grievanceOfficer` | Settings, Contact and legal | the call and WhatsApp links follow the numbers, written once (`telHref`, `whatsappHref`; the phone menu's WhatsApp link in store.ts too); the seller's GST state follows the GSTIN's first two digits (`sellerStateCode`) |
| `policies.*` (the return window; the money rules: `freeDeliveryFrom`, `standardFee`, `expressOn`, `expressFee`, `expressCutoffHour`, `payMethods`, `upiMaxPerTransaction`, `codMinOrder`, `codMaxOrder`, `codExcludedPins`, `codCheck`, `codFee`; `holdMinutes`; the order limits, stock messages and checkout's optional parts) and every `standIn` promise in src/content/facts.ts | Settings, Policies | amounts in paise, GST inclusive; the fees, threshold and switch have defaults, so a document saved before them parses with the starting values (only a key missing altogether is filled in: a field the form sends empty is refused under its name) |
| `delivery.*`, the express cities phrase | Settings, Delivery | keys added later are filled in when missing; a document stored with one `carrier` reads it as the first of `couriers` |
| `announcement` | Site, Announcement | live on the shop |
| `nav`, `services`, `menuLinks`, `popularSearches`, `footer` | Site, Menus and footer | |
| tokens.css named colours, `--tracking-wordmark`, the house face; `themeColor` follows the ground | Settings, Appearance | |
| src/content help, legal, house pages | Site, Pages | |
| src/content/journal.ts, `journalIndex` | Site, Journal | |
| src/content/campaign.ts (campaigns, services) | Site, Home page | The services section was written in the home page's code on main; its words are now `services` of `home.men` |
| src/content/collections.ts | Site, Collections | |
| src/content/size-charts.ts | Catalogue, Size guide | the size guide page (`sizeChart` sections) and the size guide drawer on product pages; measurements of the shop's own are added in the office |
| the catalogue's categories and fabrics (seeded from src/server/data/catalogue.ts) | Catalogue, Categories and Fabrics | tables of their own, not documents |

**Fixed in code**: `storageKeys`, `locale`, `currency`, `timeZone`, `orderPrefix`, `returnPrefix`,
the wording of invoices, the shop's own size systems, the woven labels, the four
house typefaces and the interface face, and the fixed pages; the reasons
are under "Store settings, live everywhere" above. Every other value in the table is live.

## The words of the messages (`messages`; Messages, Wording)

What the shop writes to its customers: src/content/messages.ts holds the starting words of every kind
(`{ subject, email, mobile }`), and the document only what the owner has changed, so a correction in the
code reaches every shop that has not changed that text:
`{ kinds: { [kind]: { off?, subject?, email?, mobile? } }, signOff?, senderName?, replyTo?, footer? }`.

- **src/lib/site/messages.ts** (pure; the office's screens use it in the browser). `MESSAGE_KINDS`: each
  kind's group, when it is sent, channels, details, those that must stay (`keep`), those that are empty in some
  messages (`sometimes`), and why it is always
  sent (`always`) or what customers miss without it (`without`, for those that can be switched off: Out
  for delivery, Order delivered, Return picked up, Exchange completed, Return received, Exchange
  received). A kind is finer than the `template` its messages are listed under: an order cancelled by the
  shop opens otherwise than one cancelled by the customer. `withMessage` changes one kind of the
  document, `wordsFor` gives the texts in use, `isReworded` whether they are the owner's,
  `detailOptions` and `endOptions` what Insert a detail offers, `smsLength` the characters and parts.
- **Details** are written `{{orderNumber}}`. They are not the site's facts: in `DOCUMENTS` the document's
  `facts` is a check of its own, `messageProblems`, run with the others as it is published or scheduled,
  by path (`kinds.order-dispatched.email`): a detail the message does not have, one that must stay and is
  missing, a curly bracket left over, one of `sometimes` in the same sentence (or brackets) as one that must
  stay, which would leave a hole, and a text of which nothing would be left (`messageTextProblem`). A draft is saved with them, to finish later. The schema itself checks lengths only, so a detail renamed in the code costs the owner one text
  (its starting words are used), never the document; `messagesNotInUse` tells the screens, which say so. The
  switch of a kind that is always sent is dropped as the document is read.
- **`compose(text, details, keep)`** leaves out a sentence, or words in brackets, with a detail that does not
  apply; a line of which nothing remains goes with it. One that states what must stay in its message
  (`keep`) is kept. Sentences end at a full stop or at Hindi's danda, not after "No." or "Rs.".
- **What a message is about** is kept beside its words, never read from them: a back-in-stock message leaves
  only while the product in `outbox.product_slug` is on sale (src/server/send-messages.ts).
- **src/server/message-details.ts** works out what the details say; src/server/messages.ts writes with
  them (`write`), and src/server/admin/message-samples.ts samples every kind for the preview.
- **The ends of an email**: the closing words (`signOff`), the name it comes from and where a reply goes
  (`messageSender`: the store's name and customer care's address while blank), and the line at the foot
  (`footer`; src/server/email-look.ts). A logo of the store's own stands on the panels' colour there, so that
  dark letters on nothing are seen where a mail program turns the email dark. The address it comes from is the hosting's (`EMAIL_FROM`).
- **Switched off**, a kind is never written, and what promises it does not: `sendsMessage(kind)`
  (src/server/senders/updates.ts) for a page, `isMessageOn(settings, kind)` with the document at hand. A new
  page or office line that promises one of the six asks first.

- **The screens** (`src/app/(admin)/admin/(office)/messages/wording`): the list by group, with the
  sender and the closing words; a page for each kind; `sender`. All of them edit the one document, so
  they share one draft and one history: `load.ts` reads what every screen needs, `form.tsx`
  (`WordingEditor`) holds the whole document and saves it, each editor changing its own part, and says
  which other messages the draft changes (`messagesChanged`). `Preview.tsx` draws the email with
  `emailHtml` (src/lib/email-html.ts) from the words as they are typed
  (`composeWords`, which `composeMessage` uses for the messages themselves), and the text for the mobile
  number with its length. The WhatsApp half of a heading shows only while WhatsApp is offered.

Adding a kind: its words in src/content/messages.ts, its row in `KINDS` (`sometimes` is held to its conditions by
the test below), its details' sentences in
message-details.ts with a sample, its sender in messages.ts, its name in src/lib/admin-messages.ts and its
conditions in tests/integration/message-words.test.ts, which holds every starting text word for word.

## Men only (design/STITCHFORD.md §3)

The shop sells men's clothing only. The two-sided shop's machinery (spec/SIDES.md) stays, pinned to
men: `settings.sides` is `{ women: false, men: true }` in the starting settings, and every fallback
in code is men-only (`MEN_ONLY` in src/lib/sides.ts: the proxy when the database cannot be read,
the side of a product or category stored without one, back-in-stock, the home page). Nothing in the
office can open the women's side: the Women and Men screen, its preview and actions, the header's
"Women is off" line and every Women or Unisex choice are gone (src/server/admin/README.md, "Men
only"). The schemas still parse what the two-sided shop stored (`nav.women` may be empty,
`home.women` is a dormant, neutral copy of the men's home, `shownWhen` and one-side wording are
read), so an older database needs no migration.

| What | Where |
|---|---|
| The model, pure and unit tested: `scopeOf` (here always men only: `only` 'men', `closed` 'women'), `isSideOpen`, `sellableSides`, `listedSide`, `homeSide`, `sideOfPath`, `linkIsOpen` (the link guard), `searchTerms`, `shownIn`, `oneSide`, `notFoundLinks`, `breadcrumbRoot` ("Home", at /), `searchDescription` | `src/lib/sides.ts` |
| The scope the shop reads: `getShopScope()` (`'use cache'`, tags `site:sides` and `catalog`; no cookie, so it is in every static shell). Server Components pass `scope` down; Client Components get it from their server parent | `src/server/site/sides.ts` |
| The proxy's read, straight from the database, kept a minute | `src/server/sides-paths.ts`, `src/proxy.ts` |
| The page cache's guard for every publish, and what a new start or a second copy of the shop hears of it | `src/server/page-cache.cjs`, `src/server/expired-tags.ts` (src/server/admin/README.md, "Publishing and the page cache") |

**Addresses.** `/` is the home page (src/app/(shop)/page.tsx, the men's home drawn by `HomeView`
from `home.men`); `/men` answers 308 to `/`, keeping the query; the shirt types stay at
`/men/<type>` with `/men/new-in` and `/men/sale`. `/women` and everything under it are ordinary
unknown addresses: the proxy answers them with the shop's static 404 page, as it does any address it
does not know (there is no closed-side page and no closed-side header). A product, story or fabric
stored for women by the two-sided shop is unknown in the same way. A request still carrying the
two-sided shop's side cookie has it deleted (the cookie policy's one cookie stays true). The sitemap
and robots.txt keep to the men's addresses, with the home page at `/`.

**The sellable rule, at the lowest layer.** A product is on sale while it is active and its side is
open, so a women's row left in an older database is never listed, searched, sold, saved or
counted. The rule is applied in one place per kind of read, never in page code: `sellableWhere(scope)`
in src/server/catalog.ts (`listProducts`, `searchProducts`, `getProduct`, `getProductSlugs`,
`getCategories(side)`, `getFabrics`), src/server/listing.ts (`getCollection`, the listing items,
`countSearchResults`, `searchesThatFind`), src/server/related.ts (the rails), `isProductShown` and
`isStoryShown` (src/lib/site/shown.ts) for every editor's pick, the cart (`loadCart` splits `lines`
from `unavailable`; totals and the payment limits from `lines` only), the wishlist
(`getWishlistEntries` with `sellable`; `addToWishlist` saves only a piece on sale), the live stock
of a look or a story (`getVariantStock`), Notify me, `notifyBackInStock`, `placeOrder` (the
in-transaction guard reads the sides in the transaction) and `sendDueMessages` (a back-in-stock message
waits while its product is off sale). Each cached read
takes the scope's state as part of its key. Reads that are deliberately not filtered:
`getProductForOrder` (after-sales: returns, exchanges, invoices; whatever the product's status), `getAllProductSlugs`,
`getCollectionParams({ everySide: true })`, `listStories({ everySide: true })` and
`listFabrics(BOTH_OPEN)` (`generateStaticParams`). tests/integration/sides-catalogue.test.ts and
sides-customers.test.ts insert a women's category, fabric, product and story
(tests/integration/older-rows.ts) and prove none of them reaches a customer.

**Search.** "men", "men's" and "gents" are the shop's own words: dropped from the query, so "men's
shirts" finds what "shirts" finds, and a query with no other word lists every product in the shop.
The women's words are kept, so "women's shirts" finds nothing and the page offers the newest products
instead. A product is found by its name, fabric line, summary, colours, fabric, its category's name,
and the Search words staff may add to it and to its category, all matched together (`searchFor` in
src/server/catalog.ts, which the dialog, the results page and their count share). Accents are left out on
both sides, of what is typed by `searchTerms` and of the shop's words in the query itself, and `%`, `_` and
`\` are looked for as they are typed.

**Written words.** The store's description and title, `{{sidesPhrase}}` ("men") and
`{{clothingPhrase}}` ("men's clothing"), a fabric's "Used for" and the home page's words are the
men's. The starting content names no women and pairs no sides (tests/unit/sides-content.test.ts,
the corpus guard: no "women", "woman", "her", "womenswear" or "women and men" in the starting
settings, documents, pages and stories, and no stored condition or one-side wording).

**What a visitor sees.** The shop's state reaches every surface as `scope` (Server Components read
`getShopScope()`; the shop frame hands it to Client Components through `ShopScopeProvider`, read with
`useOnlySide()`). With one side open the bands and rails use their designed short forms, so no row
is left with an empty column:

| Surface | In the men-only shop | Where |
|---|---|---|
| Header from 1080 px | no Women / Men switch; Search at the start of the row (200 px), the end keeps Account, Wishlist, Bag; the wordmark is a plain link to /, also in the static shell; the navigation placeholder holds the menu | src/ui/SiteHeader |
| Navigation row, mega menu, phone menu | the one menu, labelled "Shop"; the fabric column lists the fabrics /fabrics shows; the phone menu's sections start 12 px under the search field | src/ui/MegaMenu, src/ui/MobileMenu |
| Search dialog and /search | one category list: two columns from four rows, one ruled column for three or fewer (`searchCategoryForm`); "New in" below three shirts as compact rows (`newThisWeekForm`); popular searches that find nothing left out (`searchesThatFind`) | src/ui/SearchDialog, src/app/(shop)/search, src/lib/rails.ts |
| Home | category kickers; New in and journal bands by count (three new arrivals beside the headline; on phones an odd number keeps to full rows of two, the last left to the band's link); the fabric story's stand-in fabric (`fabricStoryFor`); stand-ins for hidden picks | src/app/(shop)/[side]/HomeView.tsx, src/lib/site/home.ts |
| Collections | "Home" as the first crumb; the empty sentence names the category alone ("There are currently no overshirts available.") | src/app/(shop)/[side]/[category], `breadcrumbRoot`, `emptyCollection` |
| Product rails, wishlist and confirmation rails, Shop the story | the short-row rule: `railPlan(kind, count)` gives each width's form, the heading's span and the cards' `sizes`; `railSection(plan)` (src/ui/RailForms) gives the section its classes | src/lib/rails.ts, src/ui/RailForms |
| Journal | the category as every kicker (`journalLabel`, `storyKicker`); the index's tiles by count (`journalGrid`, with each width's frame for the photograph's `sizes`) | src/ui/StoryCard, src/lib/journal-grid.ts, src/app/(shop)/journal |
| Fabrics | /fabrics by count (`fabricIndexForm`: the columns that leave the last row fullest, five in one row from 768 px); "Other fabrics" four at most (`otherFabrics`), in the short form for one to three and four columns from 768 px for four (`otherFabricsForm`) | src/lib/site/catalogue.ts, src/app/(shop)/fabrics |
| 404 | New in, the first category with items, Track an order, customer care | src/app/not-found.tsx, src/ui/NotFoundBody, `notFoundLinks` |
| Bag, checkout, wishlist, account | a piece that cannot be sold (archived or made a draft again, hidden with its category, colour or size, or a women's row of an older database) in a quiet "No longer available" group, never counted or charged; Pay refused with the new total | src/ui/NoLongerAvailable, src/ui/BagDrawer/parts.tsx, src/app/(checkout)/checkout/CheckoutForm.tsx |

## Tests

| File | What it proves |
|---|---|
| `tests/unit/site-cfound.test.ts` | Every schema accepts the starting content; the starting content stored with token facts, resolved with the starting settings, deep-equals today's pages, stories, journal page, home pages, bands, collection words and settings; facts cover every value of src/content/facts.ts (`facts` and `standIn`) and follow the settings; withFacts and the unknown-fact checks; the copy checks (problems and notes) and that the starting pages and stories pass them; the contrast check; versions in words; the photograph resolver; the editors' helpers |
| `tests/integration/site-cfound.test.ts` | The engine per role against a real database: the announcement's action as each role, conflicts (documents and pages), drafts, publish, discard (a story's draft discarded leaves it as published), restore, audit entries, cache tags expired, the proxy's lists (pages and stories opened and closed at once), removal refused while linked or offered, the checks before saving, a stored value that fails falling back, the photographs library (upload, search, name, description and credit changed by a manager and refused to an assistant, "Photograph by" under it on the home pages, in use not removable), `loadStartingContent` (empty tables, only what is missing, never over a change, reset) and `scripts/setup-db.ts` against a database that already has products |
| `tests/integration/setup-db.test.ts` | Every deployment's `scripts/setup-db.ts`: a shop that started with an empty catalogue (`SEED_SAMPLE_DATA=false`, its first owner from `ADMIN_EMAIL`) keeps its owner, its audit log and the owner's changes on the next deployment, never loaded with sample data; sample data only into a brand-new database, never the sample staff; what nobody has changed taking the words of the version deployed, and nothing staff changed or left as a draft; the starting seller and return window stored with orders that have none, once, and never over an order's own; the seed refusing to run with NODE_ENV=production or VERCEL set |
| `tests/e2e/site-cfound.spec.ts` | On a production build, at 1440 and 390 px: the announcement changed in the office and seen on the shop at once, turned off and on, restored; two editors and the conflict refusal; two photographs uploaded at once and described, one picked, both removed; the grouped navigation per role (an assistant reads but cannot change; a manager has no settings or staff); a staff-only preview of a draft |
| `tests/integration/site-identity.test.ts` | The store's identity against a real database: logos, icon and shared picture stored and refused; WhatsApp, telephone numbers and CIN; social pages; the announcement for certain days, checkout, and values stored before there were two; hidden links, panels and the newsletter switch; the home page's search words with facts, the verification codes, and `drizzle/0019_search_words.sql`, which carries the home page's earlier title and description to Store details (run once at the deployment that brings them) |
| `tests/e2e/site-identity.spec.ts` | On a production build, at 1440 and 390 px: each of these changed in the office, seen on the shop, and restored; a long wordmark clear of the header's buttons from 320 px; the buttons' colour typed as its code |
| `tests/unit/message-wording.test.ts`, `tests/integration/message-wording.test.ts`, `tests/integration/message-words.test.ts` | The kinds and their details, `compose`, what a save refuses, the length of an SMS; the owner's words saved per role, kept as a draft, restored, written and sent, the kinds switched off, the sender and foot line; every starting text in every condition, word for word |
| `tests/e2e/message-wording.spec.ts` | On a production build, at 1440 and 390 px: Order confirmed reworded with a detail inserted, seen in the preview, published and written to a customer's order, its original words put back; Out for delivery and Order delivered switched off, nothing queued and neither the account nor the office promising them; an unknown detail and a missing order number refused, kept as a draft; the sender and closing words; an assistant reads and cannot change |
| `tests/unit/site-csettings.test.ts` | The pure functions with settings passed in: express only while switched on, where the prefixes say, at the fee set; express sent the same day before the cut-off hour, standard the next working day, zones and days; the delivery and cash on delivery fees and the free-delivery amount set; the money rules' starting values, filled in for a document saved without them, and refused out of range in plain words; policies that contradict each other; the UPI and cash-on-delivery limits, and no EMI; a Policies document stored before EMI was taken out (STITCHFORD.md §5) still parsing with its other values; the GST state from the GSTIN (CGST + SGST or IGST, the seller kept with an order); refund dates by the window set; the product page's delivery, returns and cash-on-delivery words; the store's name, company and courier in metadata and structured data; the description and default title per open side; the side facts; the settings forms both ways (rupees, lists) for every screen, problems under list fields; which facts follow a setting |
| `tests/unit/while-shown.test.ts` | Everything the office can hide, unfinished in every way its editor allows: saved while it is hidden and kept as it was written, and each of its problems named once it is shown |
| `tests/unit/shop-rules.test.ts`, `tests/integration/shop-rules.test.ts` | Working days and holidays; PIN codes not served, added or remote and their fee; couriers, own delivery and the delivery code; the limits of an order; low stock and Notify me; checkout's optional parts; the older documents and the forms of all of them |
| `tests/unit/shop-status.test.ts`, `tests/unit/pay-methods.test.ts`, `tests/integration/taking-orders.test.ts` | The shop's status through its opening time, the paths that answer while it is closed, and the proxy's 503; orders and new payments refused while it is not open, a payment begun allowed to finish; the ways to pay in the owner's order, refused and unnamed when off, the footer's marks, `offered` parts of pages; cash on delivery's smallest order and PIN codes, and taking over a failed online payment |
| `tests/integration/site-csettings.test.ts` | Every settings screen saved per role (owners; managers for Policies only; assistants refused) and the menus (managers and owners); a manager changing the fees and the express switch, audited; express refused while off and charged at the fee set once on; the delivery and cash on delivery fees set charged to new orders only; problems under their fields with nothing saved; policies that contradict each other refused, and read as they are when stored before; rupees as typed; every menu link checked, an unknown fact refused; the conflict refusal naming who saved; restore as a new version; the audit entry and `site:settings` expired; Pages that use this value; a Policies document stored before EMI was taken out read, saved and restored with its other values; checkout and order placement following a changed cash-on-delivery and UPI limit, EMI refused whatever the form sends, the express fee; express PIN code prefixes and standard days changed in Delivery, followed by the PIN check and order placement; Pay refused, with nothing reserved and the new total, when the express fee, a price or the bag changed while checkout was open, and cash on delivery when its limit was lowered; a new GSTIN for new orders only, each order keeping its seller and return window (and an order placed before they were kept, the starting content's); messages with the store's name and courier now |
| `tests/e2e/site-csettings.spec.ts` | On a production build, at 1440 and 390 px: the cash-on-delivery limit lowered below a shirt's price and checkout refusing it with the reason (then back, and offered again); customer care's telephone changed and followed by the footer, the contact page and the WhatsApp links; a link chosen by name added to the menu by a manager and published, in the static shell's navigation placeholder, the header and the phone menu at once; express switched on with its fee changed and followed by the product page's delivery check and words and checkout's order summary, the fee then put back while the shopper is paying, and Pay refused with the new total, and express switched off again with nothing promising it; the store's name and wordmark changed and followed by the browser tab, the header (static shell) and the footer; a manager changes the Policies and reads the other settings without changing them; everything restored afterwards |
| `tests/unit/site-cpages.test.ts` | The shop's state (`scopeOf`, `shownIn`, `oneSide`, `shownWhenLine`, `normaliseShownWhen`); the starting content read as stored with both sides open, and the size guide's parts per side; a gallery left with one photograph; the side notes (headings left empty, photographs paired badly, words that pair the sides); the section editor's helpers (every kind fresh and refused until filled in, heading addresses, names and excerpts, plain storage of points and rows, table columns, products); Read next |
| `tests/integration/site-cpages.test.ts` | Pages and stories through the actions per role: a page added and published at once (facts filled in, the proxy's list, the office list), a second at the same address refused, a draft kept off the shop, the conflict refusal, restore as the draft, discard, removal and taking off refused while linked (saying where), then allowed; fixed pages never removed or unpublished, but for About once its links are gone; Last updated set as a page is published, and following a policy, the footer's cards once published, an item's return terms, a hidden category or a renamed link that alters a page's words, on that page alone; problems by section (a condition with nothing ticked, an amount in a heading, a missing page, an unknown fact); the shop's reads in each state (Women only, Men only: one-side words, parts left out, reading times); every starting page with its facts filled in; a story added as a draft, published, its side in the proxy's list, taken off and removed; the journal page's draft; the starting content's side settings |
| `tests/e2e/site-cpages.spec.ts` | On a production build, at 1440 and 390 px: a help page added and published (200 at once), linked from the footer through Menus and footer, taken off (404 at once, the footer leaving its link out), unlinked and removed; a journal story with an uploaded photograph and a product, previewed as a draft, published onto the journal and its page, taken off and removed; the returns page given a fact from the facts menu and the live value seen on the shop, then restored; a legal page and a story changed and seen on the shop's very first visit after Publish (the office page kept from prefetching the shop), then restored; the journal's introduction changed on its own screen and seen on /journal, then restored; an assistant reads the pages and stories but cannot change them |
| `tests/unit/site-chome.test.ts` | The home and collection schemas accept the starting content (stored with facts and as shown) and values stored before the newer fields; the starting values (the men's home to the brand's mock and its dormant women's copy, no gifts, Why choose us and Services in the page, the neck label and the fabric story optional for older values); values stored with the gifting and atelier bands, the gifts and the fittings tile parsed without them; a piece or story twice refused, one look row per collection; the home page's sections (the stored order and what is hidden, each of the shop's own once, up to eight added, what an added one must hold and every check on it by its field, no row of items part empty); the first screen with a photograph and a headline only; the page's own words; New in's items (chosen, then newest); what is beside Shop by category and Why choose us; Services' rows, and its first stored form read as rows; the chalk word (one of the headline's words, refused otherwise, marked where it stands whole); `isProductShown` and `isStoryShown`; the picks shown, `addressShown`, the primary stand-in and the second link by state; the journal band (default, chosen, skipped, topped up); the model lines; the fabric band forms by count; the fabric story's fabric (`fabricStoryFor`); the empty-collection words by state; look rows for New in and Sale |
| `tests/integration/site-chome.test.ts` | The home page and collection words through the actions per role (an assistant refused; a manager's draft kept off the shop, published with its facts filled in, audited and its tag expired; the conflict refusal naming who saved; discard; restore as the draft); a product or story that does not exist and a chalk word not in the headline refused by field; a story the band offers kept from removal; Why choose us and Services read from the document they once had (home.bands) until the page is saved, kept when an older version is restored, and moved across with their drafts by drizzle/0018_home_page.sql; the sections in the owner's order, hidden ones left out, links and items not shown left out, a category's newest, the category kept from removal; New in by the day first offered, chosen products first; the photograph beside the categories; the first screen closed up; the number of stories; the dormant women's page counted as no use of anything; `homePicks` with the starting picks and with picks no longer shown (the look, "Shop new arrivals", the second link left out, the photograph's stand-in or none, the journal band skipped and topped up); collection words drafted, listed as waiting, published, refused (a piece not in the shop, a second row, no pieces), the empty words with their one-side sentence, restored |
| `tests/e2e/site-owner.spec.ts` | On a production build, at 1440 and 390 px, one owner's journey each: a campaign page begun as an unfinished draft (listed on Overview and Site), finished with a button and the newest of a collection, scheduled, its time changed and cancelled, published and duplicated; a page given another web address, the footer's link following and the old address sent on, removed, brought back and an earlier version viewed; the menus as a draft, previewed, published, and restored after reading what will change; the journal hidden with every link to it, and shown again; a photograph replaced everywhere it is used; a section moved to a place, unsaved words offered again after the tab is reloaded, Save and preview, and Phone width; the standard wording of the empty bag and Page not found; the terms published with Last updated set to today; Credits taken off the shop once nothing links to it and published again; everything put back through the office |
| `tests/e2e/site-chome.spec.ts` | On a production build, at 1440 and 390 px, every change seen on the shop's first visit after Publish (the office page kept from prefetching the shop): the home page's headline and chalk word changed in a draft, previewed while the shop is unchanged, published onto /; its sections hidden, moved, added, removed and brought back, and the shop following; the first screen with a photograph and a headline only, New in with its own words and chosen items first; Shop by category with a photograph and its link, a category left out and no counts, the featured fabric's label, two journal stories; a journal story published in the office leading the home band at once; a collection's introduction and look row drafted, previewed and published onto /men/denim-shirts (the introduction is in the page but not shown on phones); no gifting band on the home page and only the shop's own five sections in the editor; the empty-collection words changed in the collections' shared words and shown by a new category with nothing in it; an assistant reads but cannot change; everything restored afterwards through the office |
| `tests/e2e/home-services.spec.ts` | On a production build, at 1440 and 390 px: Services and Why choose us changed on the Home page screen (every word, rows added and moved, size assistance, a point moved, a photograph beside the points refused until one is chosen) and on / at once, the amounts and days following Settings, Policies, an amount in the title in the shop's face; nothing on the page offers a fitting, an alteration, a repair or gifting |
| `tests/unit/site-ccatalog.test.ts` | The size charts' checks in plain words on the cell that shows them ("Bust for size M must be larger than for size S.", ranges, each size once, numbers and whole numbers), the editor's cells both ways, measurements of the shop's own (named once, not after the chart's own columns, a number for every size, on the size guide page and in the drawer in the unit shown, removed and put back); the size lines, table and size finder following an edited chart; a category's address rules (its form, New in and Sale, the side's own) and its menu link's place; the menus without a hidden category's links, and a product page's breadcrumb without it; a fabric's form, its wording for one side, its address and swatch description; the fabric grids by count; the dye book read from tokens.css, every colour named with where it shows; the contrast refusal's wording by colour and pair; nothing set on `<html>` for the starting appearance, each change as a custom property, `themeColor` from the ground; the four house faces, only the starting one preloaded; the CSV file safe in a spreadsheet, the source in words, the masked address |
| `tests/integration/site-ccatalog.test.ts` | Each screen's permission per role and every action refused to an assistant (the appearance to a manager too); categories added (address refused as reserved, taken, malformed), in the menu, the proxy's list, Shop by category and the product form at once, renamed (the menu link following, a stale form refused), hidden (404, menus, lists, their products with them; an office preview's breadcrumb without it) and shown, reordered, removal refused while products use it and allowed with its menu links; fabrics added (address and fields checked), edited with one-side wording, reordered, their side in the proxy's list, a library swatch in use not removable from the library, removal refused while products use it, the page off the proxy's list at once; size charts refused out of order beside the cell, measurements of the shop's own checked, saved for the drawer, restored; the appearance refusing a faint palette beside its colour, refusing to restore a faint version, limited to the four faces and a sensible spacing, saved and audited; the newsletter searched by address and dates, counted, exported as a safe CSV by managers and owners (403 for assistants, 401 signed out, the download audited), a subscriber removed and audited masked; the audit entries and cache tags of each |
| `tests/e2e/site-ccatalog.spec.ts` | On a production build, at 1440 and 390 px: a category added with its menu link (New in's address refused as typed), given a product in the product editor, open on the shop (200) with its header link, hidden (404, the link gone, its product's page 404 as well), its product moved back and in the shop again, and the category removed (404); a fabric added with a swatch from the library, on /fabrics and its page (200), removed (404); the page of a fabric with more products than it shows at once, with their number and Load more; a size chart's measurement out of order explained, a change and a measurement of the shop's own saved and seen in the size guide on a product page and the size guide page, restored; a colour and the page background changed and seen on the shop and in the browser bar's colour while the office keeps its own, a faint pair explained and refused, the house typeface changed and seen in the headline, the starting appearance restored (nothing set on the page); a manager reads the appearance but cannot change it; the newsletter list downloaded as a CSV file with a formula kept as text |

| `tests/unit/sides-model.test.ts`, `sides-content.test.ts`, `sides-office.test.ts`, `sides-sitemap.test.ts`, `sides-notfound.test.ts`, `page-cache.test.ts` | The model and its rules, the men-only corpus guard over the starting content, the office's marks for a row the shop does not sell, the sitemap, the 404's links, the page cache's guard (src/server/admin/README.md) |
| `tests/e2e/collections-office.spec.ts` | On a production build, at 1440 and 390 px, each changed in the office, seen in the shop and put back: a hand-picked collection, given another address, the order of products (first, and straight to a position), New in hidden, All products shown without a menu link, the opening order and the filters, a sold-out item last or in its place, a category renamed with its links and put back from History, the menu in the categories' order, a fabric and the Fabrics section, an added size chart, a sale on several products, reviews not shown, prices and stock from a spreadsheet, an older download included |
| `tests/e2e/products-together.spec.ts` | On a production build, at 1440 and 390 px: products ticked in Catalogue, Products given a new price, a badge, other returns and a place in a hand-picked collection together, and New in left with its badge, each seen in the shop and put back |
| `tests/unit/sides-surfaces.test.ts` | The short-row rule for every rail kind and count (forms, the heading's span, the cards' `sizes`), the journal tiles by count and their frames, the fabric grids by count, search's lists by count, the search page's words, the size guide's captions and the journal's kickers |
| `tests/integration/sides-catalogue.test.ts`, `sides-customers.test.ts` | The men-only guard against an older database: a women's category, fabric, product and story inserted (tests/integration/older-rows.ts) never listed, searched, sold, saved, counted or messaged about, at every choke point of the sellable rule |
| `tests/e2e/men-only.spec.ts` | On a production build: / is the home page and /men answers 308 to it with the query; every /women address is the ordinary 404 and a closed-side header from a browser changes nothing; the side cookie is deleted; robots.txt and the sitemap keep to the men's addresses; search reads "men's" as the shop's own word and finds nothing for women |
| `tests/e2e/no-women.spec.ts` | On a production build at 390 and 1440 px (834 and 1080 px from the desktop project): every page walked (home, collections, every shirt, the journal and its stories, fabrics, search, help and legal pages, wishlist, bag, 404), no word, alt, label or link of women, no switch, no row with an empty column, sharp photographs, nothing scrolling sideways; the header's balance, the menu and search dialog, the phone home's first screen, the journal's hierarchy, the 404's ways on |

A spec that changes site content puts it back afterwards, through the office (so the shop's cache
follows) or by clearing the draft it set.
