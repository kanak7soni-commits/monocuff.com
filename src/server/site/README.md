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
| The starting content, built from src/theme and src/content with token facts | `src/server/site/starting-content.ts` |
| Loading it (seed, deployments) | `src/server/site/load.ts` (`loadStartingContent`) |
| The office's engine (drafts, publish, versions, conflicts, restore, audit, invalidation) | `src/server/admin/site/*` |
| Server Actions | `src/app/actions/admin/site/*` (one file per area; `shared.ts` holds the helpers) |
| Office screens | `src/app/(admin)/admin/(office)/site/*`, `/settings/*`, `/categories`, `/fabrics`, `/size-guide`, `/newsletter`; `_shell/SiteScreen.tsx` |
| Staff-only previews of drafts | `src/app/(admin)/admin/(preview)/preview/*` with `PreviewFrame` |
| Editor components | `src/ui/admin/{RepeatList,LinkField,FactsMenu,PhotoPicker,ProductPicker,VersionHistory,DraftBar,CopyNotes,PreviewFrame}` |
| The shop's rules from the settings (delivery, payment limits, EMI, the seller's GST state) | `src/lib/shop-rules.ts` (`shopRules(settings)`, `ShopRules`) |
| The settings screens' forms, both ways, and which facts follow a setting | `src/lib/site/settings-forms.ts`, `src/lib/site/setting-facts.ts` |
| The settings screens' shared form | `src/app/(admin)/admin/(office)/settings/_form/*` (`SettingsForm`, `loadSettingsScreen`) |
| The store's name, wordmark and client services' links for Client Components | `src/ui/Brand` (`BrandProvider` in the root layout, `useBrand`, `useClientServices`) |

## Data (src/server/db/schema.ts, migration drizzle/0005_site_content.sql)

- `site_documents` (key, published, draft, version, updated_at/by, published_at/by): one row per
  `DOCUMENTS` key. Settings and lists keep `draft` null (they publish on save).
- `content_pages` (href unique, section `help | legal | house`, slug, fixed, sort, published, draft,
  status `draft | published`, version, created/updated/published at and by). The four fixed pages
  (`FIXED_PAGES`: /about, /services/fittings, /gift-cards, /credits) can be edited, never removed or moved.
- `journal_stories` (slug unique, published, draft, status, version, story_date for ordering, …).
- `content_revisions` (kind `document | page | story`, ref = key or id, version, snapshot, state,
  staff_id, created_at, note): every version saved, newest last. Index `(kind, ref, created_at)`.
- `media` (key, url, width, height, bytes, name, alt, credit, uploaded_by, timestamps): uploaded
  photographs. Built-in photographs are `src/data/images.json` (read only).
- `categories.hidden` (boolean, default false): a category hidden from the shop (Catalogue, Categories).

Every value read is checked by its zod schema; one that fails falls back to the starting content for
that document and is logged once per process (`checked()` in stored.ts), so the shop never breaks on
bad data. Before the starting content is loaded (no row in `content_pages`), pages and stories are
the starting ones.

## The shop's reads (`@/server/site`), all `'use cache'` with tags

| Function | Returns | Tags |
|---|---|---|
| `getSettings()` | `SiteSettings` (store, contact, policies, delivery, announcement, menus, appearance, sides), facts in the announcement and menus filled in | `site:settings` |
| `getFacts()` | `FactValues`: every fact's value from the live settings | `site:settings` |
| `getShopRules()` | `ShopRules`: what the sums and promises follow (`shopRules(await getSettings())`) | `site:settings` |
| `getDocument(key)` | the published document, facts filled in (`getDocument('home.women')`) | `site:doc:<key>`, `site:settings` |
| `getSizeCharts()` | the size charts | `site:doc:size-charts`, `site:settings` |
| `getPage(href)`, `listPages(section?)` | `ContentPage` (the src/content shape), facts filled in, shown as the shop sells now (`pageFor`: parts whose "Show this when the shop sells" leaves the state out are left out, one-side wording replaces the words) | `site:pages`, `site:page:<href>`, `site:settings` |
| `getStory(slug)`, `listStories()` | `JournalStory`, newest first, shown as the shop sells now (`storyFor`), reading time worked out from what shows | `site:stories`, `site:story:<slug>`, `site:settings` |
| `getMedia()` | the uploaded photographs | `site:media` |

Tag names are `SETTINGS_TAG`, `documentTag(key)`, `PAGES_TAG`, `pageTag(href)`, `STORIES_TAG`,
`storyTag(slug)`, `MEDIA_TAG` in src/lib/site/documents.ts. Every read that fills in facts also
carries `site:settings`, so a policy changed in the office reaches every page that states it.
They are part of the static shell (no request data): call them in Server Components and pass what a
Client Component needs as props. Client Components never import src/server.

## Facts (src/lib/site/facts.ts)

Stored words may contain facts, `{{returnDays}}`, `{{phoneLink}}`, `{{standardTimes}}`, replaced when
the page renders (`withFacts(text, values)`, `resolveFacts(document, values)`). `FACTS` lists each with
a label and description for editors, its group, whether it is an amount (never in the house serif)
or a link, and `compute(settings)`. Derived phrases are facts of their own (the standard delivery
times sentence, the express cities, "3 or 6" for EMI months), so words never need arithmetic on a
fact. `unknownFacts(text)` lists names that are not facts (refused when saving); `strayBraces(text)`
finds braces that make no fact. **Inside a link's address** only the facts marked `address` in
`FACTS` may stand: `{{phoneHref}}` and `{{whatsappHref}}` (addresses of their own, worked out from the
checked telephone), and an email fact straight after `mailto:` (`mailto:{{careersEmail}}`);
`addressFactsProblem(href)` refuses any other when saving and in LinkField, judging the address as
written, since a fact's value may change after the check ("/{{season}}" read /about when saved and
"//other.example", another site, once the season was changed). The read-time schema keeps the
looser `hrefShapeAllowed`, so a value stored before this rule never falls back as a whole; the
footer, like the announcement and inline links, shows the words of an address that is not one the
shop opens without a link. The settings that facts are worked out from (store, contact,
policies, delivery, appearance, sides) hold no facts; the announcement and menus may.

**Facts that follow the open sides** (spec/SIDES.md §12.3): `{{sidesPhrase}}` ("women and men",
"women", "men") and `{{clothingPhrase}}` ("women’s and men’s clothing", "women’s clothing", "men’s
clothing") are worked out from `settings.sides` (group Shop in the facts menu). The store-wide
wording follows the sides too: `storeWording(settings)` (src/lib/site/settings.ts) gives the
description (search engines, link previews, structured data) and the default title ("Tenter: coats,
knitwear and tailoring"), each with the one-side version written in Settings, Store details
(`store.oneSide.description.women`, `.titleLine.men`…; empty keeps the main words); the root
layout's metadata uses it. The region line under the footer and the phone menu is a menus value
(`menus.footer.regionLine`) that staff write; it may use these facts.

**Adding a fact**: add a row to `FACTS` with a plain label and description; if the starting content
should use it, write it as `f.newFact` in the src/content builder (the content files take a facts
object `f`: `helpPagesWith(f)`, `campaignsWith(f)`…). The unit test proves that the starting
content stored with token facts, resolved with the starting settings, is exactly today's content.

## Documents (src/lib/site/documents.ts)

| Key | Screen | Drafts | Edit permission | Facts |
|---|---|---|---|---|
| `settings.store` | Settings, Store details | no | settings.edit | no |
| `settings.contact` | Settings, Contact and legal | no | settings.edit | no |
| `settings.policies` | Settings, Policies (with every service promise) | no | settings.edit | no |
| `settings.delivery` | Settings, Delivery | no | settings.edit | no |
| `settings.announcement` | Site, Announcement | no | content.edit | yes |
| `settings.menus` | Site, Menus and footer | no | content.edit | yes |
| `settings.appearance` | Settings, Appearance | no | settings.edit | no |
| `settings.sides` | Catalogue, Categories ("Women and Men") | no | settings.edit | no |
| `home.women`, `home.men`, `home.bands` | Site, Home pages | yes | content.edit | yes |
| `collections` | Site, Collections | yes | content.edit | yes |
| `journal.index` | Site, Journal (its page) | yes | content.edit | yes |
| `size-charts` | Catalogue, Size guide | no | content.edit | no |

**Adding a document or a setting**: add its schema (src/lib/site/settings.ts or content.ts, with
limits that fit the layout and messages in plain words), a row in `DOCUMENTS` (label, `changes` in
one line, `shopHref`, `officeHref`, `drafts`, `facts`, `edit`, `copy` for the copy checks), its
starting value in `startingDocument()` (built from src/theme or src/content), and, for a screen, a
row in `ADMIN_SECTIONS` and `SECTION_SOURCES` (src/server/admin/site/overview.ts). The next
deployment loads its starting value into the live database (`loadStartingContent` adds any missing
key). Amounts are paise; forms take rupees.

**Women and Men**: `settings.sides` is `{ women: boolean, men: boolean }`, at least one true (the
schema refuses both off), changed only through Catalogue, Women and Men (`/admin/sides`, owners
only). Everything that follows from it is in "Women and Men" below.

## The office's engine (src/server/admin/site)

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
| Documents (`documents.ts`) | `readDocument(key)` (draft if any, else published, with `info`: version, hasDraft, who saved and published, when), `saveDocument(actor, key, value, version, { publish })`, `publishDocument`, `discardDocumentDraft`, `restoreDocument(actor, key, revisionId, version)`, `documentHistory(key)` |
| Written pages (`pages.ts`) | `listOfficePages`, `readPage(id)`, `pageHistory`, `createPage(actor, { section, slug, document })` (a draft), `savePage(…, { publish })`, `publishPage`, `discardPageDraft`, `unpublishPage`, `removePage` (refused for fixed pages and while anything links to it, saying where), `movePage`, `restorePage`, `pageHref` |
| Journal (`stories.ts`) | `listOfficeStories`, `readStory`, `storyHistory`, `createStory`, `saveStory`, `publishStory`, `discardStoryDraft`, `unpublishStory`, `removeStory` (refused while Read next or a home band offers it), `restoreStory` |
| Photographs (`media.ts`) | `listLibrary({ q, kind })` (with where each is used), `getUploadedPhotograph(id)`, `uploadPhotograph(actor, bytes, details)` (processPhotograph: 2,000 px JPEG, stored by src/server/storage), `updatePhotograph`, `removePhotograph` (refused while used) |
| Where things are used (`usage.ts`) | `whereLinked(href, except?)`, `whereStoryChosen(slug)`, `photographUsage()`, `placesSentence(places)` |
| Checks (`engine.ts`, `paths.ts`) | `checkForSave(schema, input, { copy, factsAllowed })` (schema, facts, copy checks; problems by field path), `checkContext()`, `sitePathIndex()` (every address that answers), `shopProductSlugs()`, `conflictFor`, `changedPaths`; `currentFacts()` and `readableTitle(value, facts)` for any stored title staff read in a list, a usage line or a refusal ("About Tenter", never "About {{name}}") |
| Editors (`editor.ts`) | `editorContext()` (facts with values now, site addresses), `loadDocumentEditor(key)` (document, history, context) |
| Pickers (`products.ts`) | `searchShopProducts(q)`, `pickedProducts(slugs)` (names, prices and photographs for ProductPicker) |
| Screens (`overview.ts`) | `lastChange(section)`, `lastChanges(sections)`, `SECTION_SOURCES` |

**Versions and conflicts**: every form carries the version it was opened at. Saving over a newer
version is refused, with who saved and when: "Priya Nair saved this at 3:40 pm. Open the latest
version to see their changes." (`conflict: true`; the editor shows `ConflictNotice`). Restoring an
old version saves it again as a new version (published at once for documents without drafts, as the
draft otherwise), after checking it again (a page it links to may have gone).

**Checks before saving** (`src/lib/site/checks.ts`, `copy-checks.ts`): problems block saving, each by
its field path (`blocks.3.text`, `link.href`): an amount in a field set in the house serif (written
or as a fact), a link that is not a site address, https, tel or mailto (`linkKind`; a backslash never
makes a site address, since browsers read "/\\other.example" as another site), a fact inside an address
other than the telephone and WhatsApp addresses or an email after mailto: (`addressFactsProblem`, see
Facts), a site address with no page,
a photograph that is not one of the shop's own files or in the library's storage (`isPhotoAddress`:
/images/…, /uploads/…, Vercel Blob; another storage adds its host there, as in next.config.ts),
missing or poor alt text, a description for search engines over 160 characters with its facts filled
in, an unknown fact, a product not in the shop, a duplicate address (pages and stories). House-style
notes (exclamation marks, [BRACKETS], "A · B", "click here", the glossary, American spelling, straight
apostrophes, "10am") come back as `notes` and never block. The editors run the same pure checks as
staff type (`checkCopy`).

## Actions (src/app/actions/admin/site)

`documents.ts`: `saveDocumentAction` (form fields `key`, `version`, `value` = the document as JSON,
`intent` = `draft | publish`), `publishDocumentAction`, `discardDocumentDraftAction`,
`restoreDocumentAction` (+ `revision`). `announcement.ts`: `saveAnnouncementAction` (named fields).
`photographs.ts`: `updatePhotographAction`, `removePhotographAction`, `pickerPhotographsAction(q)`.
`products.ts`: `pickerProductsAction(q)`. Uploads: `POST /admin/site/photographs/upload` (multipart
`file`, `name`, `alt`, `credit`; content.edit; left out of the proxy so the body is not buffered
twice). Each action's first argument is typed `unknown` so it fits `useAdminForm`, `ConfirmDialog`,
`DraftBar` and `VersionHistory` alike. Add your area's actions as a new file here.

## Permissions (src/server/admin/permissions.ts)

| Permission | owner | manager | assistant | Covers |
|---|---|---|---|---|
| `content.view` | yes | yes | yes | Every Site and Settings screen, Categories, Fabrics, Size guide, previews |
| `content.edit` | yes | yes | no | Home pages, collections, pages, journal, menus and footer, announcement, categories, fabrics, size charts, photographs; restoring their versions |
| `settings.edit` | yes | no | no | Store details, contact and legal, policies and promises, delivery, appearance, Women and Men; restoring their versions |
| `newsletter.manage` | yes | yes | no | Newsletter subscribers |

The navigation is grouped (`ADMIN_GROUPS`, `groupsFor(role)`): Shop, Catalogue, Site, Settings.
`permissionForPath` gives `/admin/site`, `/admin/settings` and `/admin/preview/…` content.view; each
section's own permission otherwise.

## Screens: the pattern

Every Site and Settings screen starts with `SiteScreenHeader` (`_shell/SiteScreen.tsx`): breadcrumbs,
the title, what it changes in one line (`ADMIN_SECTIONS[].description`), "View on the shop" (new tab)
and "Last changed today at 3:40 pm by Priya Nair." from the audit log (shown only to staff who
may open the screen). Request-time parts render
inside Suspense.

Editors are Client Components fed by a Server Component: the document, its version, the state line
(`draftLine(info)` for documents with drafts), `historyRows(history, version)`, `context.facts`,
`context.paths`, and `readOnly` for someone without the edit permission. Group the form's parts with
hairlines, one primary button (in `DraftBar`), problems beside each field (`form.errors[path]`), notes
in `CopyNotes`, `VersionHistory` below. `DraftBar`, `VersionHistory` and the dialogs hold forms of
their own, so they sit outside the editor's `<form>` (DraftBar's buttons submit it by id). For
documents edited as a whole, keep the value in state and send it as JSON (`<input type="hidden"
name="value" value={JSON.stringify(value)} />`); `getIn`, `setIn`, `moveItem`, `errorsUnder` and
`errorsAfterReorder` (src/lib/site/edit.ts) help map the server's paths to fields. Hold the value
and version with `useDocumentState` (src/ui/admin/DraftBar): when a newer version reaches the page
while staff have typed, it keeps their words and the version they typed on, so saving is refused as
a conflict instead of writing over someone else's change.

**Preview convention**: a staff-only preview is a page under `/admin/preview/<kind>/<id>` in the
`(preview)` route group: it calls `requireStaff('content.view', path)` inside Suspense, reads the
draft, fills in facts from `readStoredSettings()` (fresh), and renders the shop's own component inside
`<PreviewFrame what="the draft of …" backHref shopHref>`, which adds the Preview band and the shop's
frame (`current` when nothing is waiting to be published, so the band does not call it a draft). Office pages are noindex (layout metadata and the proxy's X-Robots-Tag). Worked example:
`/admin/preview/pages/[id]`. The editor's `DraftBar previewHref` links to it (new tab).

## Worked example: the announcement, end to end

1. **Schema and starting value**: `announcementSettingsSchema` (on, text ≤ 140, shortText ≤ 60, link
   label ≤ 32 and address) in settings.ts; the starting value from `store.announcement` with `on: true`
   (starting-settings.ts); `DOCUMENTS['settings.announcement']` (content.edit, facts allowed,
   `announcementFields` for the copy checks).
2. **Shop**: `SiteHeader` reads `getSettings()` and renders `AnnouncementBar` (src/ui/SiteHeader/
   Announcement.tsx), nothing when off. Cached in the static shell; tagged `site:settings`.
3. **Screen**: `/admin/site/announcement/page.tsx`: `SiteScreenHeader section="site-announcement"`,
   then in Suspense `requireStaff('content.view')`, `loadDocumentEditor('settings.announcement')`, and
   `AnnouncementEditor` with the value, version, state line, facts, addresses, history and `readOnly`.
4. **Editor** (`AnnouncementEditor.tsx`): a live preview of both lines with facts filled in; Switch
   (hidden `on`), the lines with `FactsMenu`, `LinkField name="link"`, hidden `version`; `useAdminForm
   (saveAnnouncementAction)`; `ConflictNotice` on `conflict`, else `FormAlert`; `CopyNotes` from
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
| `/help/[slug]`, `/legal/[slug]`, `/about/[slug]` | `getPage(href)`; `generateStaticParams` from `listPages(section)` | A page published later renders on its first visit (dynamic params, no rebuild); `notFound()` when there is none. `instant = false`, as the side home. |
| `/about`, `/services/fittings`, `/gift-cards`, `/credits` | `getPage(href)` | The four fixed pages (`FIXED_PAGES`): never removed or moved. |
| `/journal` | `getDocument('journal.index')`, `listStories()` | `JournalIndexView` (shared with the journal page's preview) |
| `/journal/[slug]` | `getStory(slug)`, `listStories()` for Read next; `generateStaticParams` from `listStories()` | `StoryArticle` (shared with the story preview); Read next is `readNextFor(story, stories)` (read-next.ts): the story chosen, or the newest other story on the journal when it has gone |
| home page journal band (`[side]/HomeView.tsx`) | `shownStories()` through `homePicks()`: the stories chosen in Site, Home pages, or this side's newest leading, then the next three | see "Home pages and collections" below |
| `sitemap.ts` | `listPages()`, `listStories()` | `lastModified` from `updated` and the story's date |

`ShopContentPage` (src/ui/ContentPage) renders a page as the shop does: the section links beside it
from the live footer (`sectionFor(href, settings.menus.footer.columns)`), "On this page" from its
headings, the product cards its Product sections show, and FAQPage structured data from its
questions. The proxy's editorial list (`readEditorialPathsWithSides()` in src/server/editorial-paths.ts)
lists every published page and story with its side (a story for one side carries it; everything
else null), so a page published answers 200 at once and one taken off 404 at once.

**"Show this when the shop sells" and "Wording for one side"** (spec/SIDES.md §12). Every section,
list point, table row and photograph of a gallery may carry `shownWhen` (`['both', 'women']`: the
states it shows in; absent: always); paragraphs, headings, notes, quotes, list points, figure titles
and captions, a page's description and introduction may carry `oneSide` (`{ women?, men? }`: the
words used instead while the shop sells one side). `scopeOf(settings.sides)` gives the state;
`pageFor`, `storyFor` and `blocksFor` (src/content/text.ts) apply it (a gallery left with one
photograph becomes a photograph beside the words; reading times count what shows). With both sides
open everything reads exactly as stored. The starting content sets them as SIDES.md §12.4 lists
(size guide, privacy and cookie policies, About, Fittings, the journal); the integration test pins
them. `normaliseShownWhen` stores all three ticked as no condition; `shownWhenLine` says a condition
in the office's words. The editors' live checks (`sideNotes`, `wordingNotes` in
src/lib/site/side-checks.ts) note a heading with nothing under it in a state, two photographs in a
row of which both or neither show, and words that pair the sides ("women and men") where they show
with one side off; the server refuses a condition with nothing ticked.

**Office screens** (content.view to read, content.edit to change):

| Screen | What it does |
|---|---|
| `/admin/site/pages` | Every page by part of the site (Help, Legal, The house) with where it stands, its address and who changed it last; Add a page |
| `/admin/site/pages/new` (`?section=`) | `PageEditor` with a blank page: part of the site, address (worked out from the title, editable until added); the first Save draft or Publish adds it and moves to its screen |
| `/admin/site/pages/[id]` | `PageEditor`: title, description for search engines (with its count of 160 characters, facts filled in), introduction, Last updated (with Today), buttons after the introduction (two at most, the first filled), the sections (`BlockEditor`); one-side wording for the description and introduction; DraftBar (Save draft, Preview, Publish, Discard draft); Take off the shop and Remove (`TakeOff`, refused and listed while anything links to it; never for a fixed page); VersionHistory |
| `/admin/site/journal` | Every story with its state, journal and date; the journal's own page; Add a story |
| `/admin/site/journal/new`, `/admin/site/journal/[id]` | `StoryEditor`: address, title, standfirst, description, kind, journal (both, Women, Men), byline, date, seasonal ground, the photograph at the top and the cards' own (`PhotoPicker`, upload in place), its title and caption with one-side wording, the sections, the reading time as the shop works it out, Shop the story (`ProductPicker`, six at most), Read next; the same bar, take off, remove and history |
| `/admin/site/journal/intro` | `JournalIndexEditor`: the journal page's title, description and introduction (`journal.index`, drafts) |
| `/admin/preview/pages/[id]`, `/admin/preview/stories/[id]`, `/admin/preview/journal` | The drafts in the shop's own components (`ShopContentPage`, `StoryArticle`, `JournalIndexView`), shown as the shop sells now |

The editors are fed by `loadPageEditor(id)`, `loadNewPageEditor()`, `loadStoryEditor(id)`,
`loadNewStoryEditor()` (src/server/admin/site/written.ts: the value, its versions, the facts and
addresses, the products its sections and Shop the story show, the stories Read next can offer, what
links to it, the shop's state) and `blankPage()`, `blankStory(today, readNext)`.

**Actions** (src/app/actions/admin/site/pages.ts, stories.ts; every one `authorizeStaff('content.edit')`,
then the engine checks again): `savePageAction` (`value` = the page as JSON, `intent`; without `id`
it adds the page at `section` and `slug`, publishing it at once with intent publish; the result
carries `id` and `href`), `discardPageDraftAction`, `unpublishPageAction`,
`removePageAction`, `restorePageAction` (+ `revision`; the result carries the restored `value` for
the editor); `saveStoryAction` (without `id`: adds at `slug`),
`discardStoryDraftAction`, `unpublishStoryAction`, `removeStoryAction`, `restoreStoryAction`. The
journal's page uses `saveDocumentAction` with `journal.index`.

**BlockEditor** (src/ui/admin/BlockEditor; the pure parts in src/lib/site/block-editing.ts): the
sections of a page or story listed by kind and first words (facts filled in), each opened to its own
form; Add a section (end) and Add a section below (in an open section) open the plain menu
(`BLOCK_KINDS`: Paragraph, Heading, Smaller heading, List, Table, Note, Terms and descriptions,
Questions and answers, Photograph, Photographs side by side, Quote, Product, and Size chart on
pages); Up, Down and Remove name their section, Remove has Undo; a heading's address is worked out
from its words while it is new (`anchorFor`, kept apart from the others) and editable; tables add,
remove and move columns (`addColumn`, `removeColumn`, `moveColumn`), mark "numbers" columns and add
rows; photographs through PhotoPicker with their place on the page; products through ProductPicker;
Add link writes `[words](address)` with a LinkField; the FactsMenu; "When the shop sells one side"
(`SideOptions`: show this when the shop sells, wording for one side) on every section, point, row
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
argument: `deliveryOptions(pin, state, now, rules)`, `isExpressEligible(pin, rules)`, `zoneFor`,
`dispatchDate` (src/lib/delivery.ts), `emiPlans(total, rules)` (emi.ts), `totals(lines, rules,
options)` (pricing.ts, also the UPI, cash-on-delivery and EMI limits), the refund dates
(`refundWindow(speed, windows)`, `refundExpectedBy`, refunds.ts), `deliveryParagraphs(price,
name, settings)` (product-page.ts), the structured-data builders (`organizationNode(settings)`,
`productJsonLd(product, settings)`…), `pageMetadata({ siteName })`, `titleTemplate(name)`,
`carriers(name)`. A module-level constant built from a store value became a function. Client
Components receive values as props from their server parent (the header passes the menus, the
brand and the WhatsApp link to MegaMenu, MobileMenu and SearchDialog; checkout passes the rules to
CheckoutForm and PaymentOptions; the product page passes them to BuyBox and PinCheck) and never
import src/server. Components deep in the page that state the store's name or client services
(the sign-in form and drawer, the error pages) read `useBrand()` / `useClientServices()` from the
`BrandProvider` the root layout renders with the live values. `STARTING_RULES` and
`startingSettings` are for tests and the styleguide only.

**What an order keeps.** Order placement (`placeOrder`) reads the same cached live settings checkout
read: the express PIN codes and fee, the payment limits (UPI, cash on delivery, EMI and its months),
the gift note's length, the UPI payee. It charges only what the shopper saw: the form posts the lines
and the total its page showed (`expected`), and when the bag's lines differ ("Your bag has changed.
Please check it and place your order again.") or the total worked out now differs (a fee or a price
changed in the office while checkout was open: "Your total is now ₹20,000. No money has been taken.
Please check your order and place it again.", `totalChangedRefusal` in src/lib/checkout-changes.ts),
nothing is reserved or charged; the result carries `changed: { total, lines? }`, `placeOrderAction`
refreshes the page, and checkout shows the new total on Pay. Each new order records the seller (`orders.seller`:
legal name, address, GSTIN and its state, from Contact and legal; migration
drizzle/0006_order_seller.sql) and its return window in days (`orders.return_days`), so a new GSTIN
or a shorter return window applies to orders placed after the change: the invoice, CGST + SGST or
IGST, the return request and the account's "Return by" keep what the order was sold under. Read
them with `orderSeller(order)` and `orderReturnDays(order)` (src/lib/invoice.ts), never from the
settings now. An order placed before they were recorded was sold under the starting content
(src/theme/store.ts): every deployment stores those values with any order that has none
(`backfillOrderSellers` in load.ts, run by scripts/setup-db.ts; the seed's sample orders carry
them too), so no later edit of store.ts can move an issued invoice or an open return window, and the
helpers give the same values for an order placed by the previous build while a deployment was under
way, until the next one fills it in. A stored gift note longer than the limit now is refused at
placement, as a typed one is. Messages (src/server/messages.ts) name the store, client services and
the courier as they are now; their wording is fixed in code (below).

**The screens** (every one `SiteScreenHeader`: what it changes, View on the shop, last change):

| Screen | Document | Who changes it | What it holds |
|---|---|---|---|
| `/admin/settings/store` | `settings.store` | owners | Name, wordmark, the office's name; description and the words after the name in the browser tab, with a search-result preview; the season; the wording while one side is closed |
| `/admin/settings/contact` | `settings.contact` | owners | Client services (telephone, with the call and WhatsApp links it gives; email; hours), the atelier, the company (legal name, registered office, GSTIN with the GST state it implies, and that a new one applies to new orders only; the UPI ID payments go to), the Grievance Officer |
| `/admin/settings/policies` | `settings.policies` | owners | Returns and alterations, express delivery (fee in rupees, the cut-off hour as a choice), the payment limits in rupees, EMI (months as tick boxes, no-cost and with interest, the rate in per cent), gift cards, and every service promise (refund times, reply times, the gift note's length, pickup hours…) |
| `/admin/settings/delivery` | `settings.delivery` | owners | Express PIN code prefixes and the cities phrase customers read, standard working days by zone, remote prefixes, the carrier |
| `/admin/site/menus` | `settings.menus` | managers and owners | Women and Men navigation (order, sale emphasis), the services column, the phone menu's links, popular searches, the footer's newsletter title and line, its columns and links, the payment marks and sentence, the region line; every address checked with LinkField |

Owners edit the four Settings screens (`settings.edit`); managers see them read-only ("You can see
these settings but not change them. Only owners can."); assistants read every screen. Each value's
field lists **Pages that state this**: the facts that follow it (`factsFollowing(group, path)`,
worked out by changing the value a little and seeing which facts move, so a new fact is covered
without a list to keep) and the stored pages, stories and documents whose words use one of them
(`factUsage()` in usage.ts, published or in a draft), each linked to its editor
(`whereSettingsStated(group, paths)`, src/server/admin/site/settings.ts).

**The forms.** `SettingsForm` (settings/_form) holds every value as text named by its path in the
document (`returnDays`, `promises.refundWindow`, `standardDays.metro`), so a problem the schema
finds comes back under the field that shows it (`errorsByField`: a problem with one item of a list
goes to the list's field). `SETTINGS_FORMS[group].toForm` / `.fromForm` (src/lib/site/
settings-forms.ts) turn a document into fields and back: amounts in rupees as typed ("₹7,500",
"1,00,000"), the EMI rate in per cent, months and PIN code prefixes as lists; nothing there judges a
value, so the schema's plain message is the one shown. `Section`, `SettingField` (`kind`: text,
lines, rupees, count, tel, email, list, months, hour), `LiveNote` and `useFormValues()` build a
screen; `loadSettingsScreen(group, path, statedPaths)` reads the document, its versions, who may
change it and where each value is stated. One primary button (Save, in `DraftBar drafts={false}`),
`ConflictNotice` on a newer version, `VersionHistory` with Restore.

**Actions.** `saveSettingsAction` (src/app/actions/admin/site/settings.ts: `group` = store |
contact | policies | delivery, `version`, the named fields; `authorizeStaff('settings.edit')`, then
`saveDocument(…, { publish: true })`). The menus are saved whole with `saveDocumentAction`
(`settings.menus`, content.edit). Restore is `restoreDocumentAction` for all five. Every save and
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

- **The wording of customer messages and invoices** (src/server/messages.ts: order confirmed,
  dispatched, a new delivery date, out for delivery, delivered, cancelled, refund issued, the return
  steps, back in stock, the sign-in code; the tax invoice's headings and legal lines in
  src/app/(print)/invoice). They are transactional and legal wording built around each order's data
  (numbers, amounts, dates, the carrier), written to DESIGN.md §13; the store's name, client
  services, the courier and the seller in them follow the settings.
- **The size systems** (`SIZE_SYSTEMS`, src/lib/admin-products.ts): which chart a product's size
  guide, size finder and conversion line ("S is UK 8 and EU 36.") use. The charts' measurements are
  edited in Catalogue, Size guide, and a product may be sold in any size typed, but a new kind of
  sizing needs its own chart, finder rules and conversion in code.
- **The woven labels** (`PRODUCT_LABELS`: New season, Hand-finished): a DESIGN.md component with its
  own capitals and Manila colouring, each word checked to fit the label.
- **The kinds of journal story** (`JOURNAL_CATEGORIES`: Making, Care, Fittings, Travel, in
  src/lib/site/content.ts): the journal's kickers and, with one side open, every story's label.
- **The four house typefaces** (`HOUSE_FACES`, src/theme/faces.ts) and the interface face: next/font
  must name each face in code, and each was checked at the house serif's sizes (amounts are never
  set in it, so none needs the rupee sign); Settings, Appearance chooses among them. To offer
  another, edit src/theme/fonts.ts, faces.ts and house-faces.ts together.
- **The four fixed pages** (`FIXED_PAGES`: /about, /services/fittings, /gift-cards, /credits): the
  header, footer and other pages link to them by address, so they can be edited but never removed or
  moved.

Two places keep the starting content as a fallback rather than a live read: the global error page
(`src/app/global-error.tsx` replaces the root layout when it fails, perhaps reading the settings, so
it states the values the tab last showed, `lastKnownBrand()`, or the starting ones) and
`themeColor` in the root layout's viewport (a live read of Settings, Appearance's page ground in
`generateViewport`, with the starting value as its fallback).

## Home pages and collections (Site, Home pages and Site, Collections)

**On the shop.** The words, photographs and picks of the home pages and the collections are the
published documents, read through `getDocument` with their facts filled in; everything else on those
pages stays catalogue content (categories and counts, New in, the fabrics, prices, the grid and its
filters).

| Route | Reads | Notes |
|---|---|---|
| `/women`, `/men` (`[side]/page.tsx`, drawn by `HomeView.tsx`) | `getDocument('home.women' \| 'home.men')`, `getDocument('home.bands')`, `getSettings()`; `homePicks(side, home, scope)` (src/server/site/home.ts) | Static shell as before (every read cached; nothing reads the request). The title and description for search engines and the share image are the document's (`title` falls back to "Women’s clothing" / "Men’s clothing" for a value stored before it was editable). `HomeView` is shared with the staff preview. |
| `/{side}/{category}`, New in, Sale (`[category]/page.tsx`, drawn by `CollectionView.tsx`) | `getDocument('collections')`: `collectionIntroduction`, `lookRowFor`, `showsFittingsTile`, `emptyCollection` (src/content/collections.ts, each taking the words given) | The introduction of any collection by its key (`collectionKey(side, kind, slug)`: "women/coats-jackets", "men/new-in", "women/sale"; a category without one shows its catalogue description); one shop-the-look row per collection; the fittings tile's words and the collections it leaves out; the empty-collection words. `CollectionView` is shared with the staff preview. |

**What the documents hold** (schemas in src/lib/site/content.ts, starting values from
src/content/campaign.ts and collections.ts):

- `home.women`, `home.men`: `title`, `description`; `hero` and `phoneHero` (library photographs with
  width, height, alt and their crop `position`, "50% 60%"); `heroTitle` (the italic line); `look`
  (product addresses, up to four, none allowed); `headline.text` and `headline.chalk` (the marked
  word: one of the headline's words as written, `chalkProblem`); `intro` and `introOneSide`;
  `primary`, `secondary` and `secondaryOneSide` (links); `categoryFeature` (`slug`, `position`);
  `gifts` (an ordered list, up to six: the band shows the first two shown); `journal` (story
  addresses, up to four, in order; empty: the newest four).
- `home.bands`: `gifting` (`on`, `title`, `line`, `categoryLabel`, `note`), `services` (Our services
  at the foot of both pages: `title`, `sentence`, `fittingLink` and `whatsappLink` (the links'
  words), and `delivery`, `alterations`, `repairs`, each a `name` and `text`; its links open fixed
  addresses: /services/fittings, the store's WhatsApp address, /help/delivery and
  /services/fittings#alterations and #repairs; the days are `{{returnDays}}` and
  `{{alterationDays}}`; a value stored before it existed reads as the starting words, `servicesWith`
  in src/content/campaign.ts) and `atelier` (`image`,
  `caption`, `title`, `intro`, `details` (three), `services`). `gifting.line` is the band's first
  line, which used to be the announcement's first sentence: its starting value is that sentence
  (`firstSentence(store.announcement.text)`); a value stored before it existed falls back to the live
  announcement's first sentence, so nothing changes until staff write their own. `gifting.on: false`
  leaves out the band and its row under Shop by category on both pages.
- `collections`: `introductions` (by collection key), `lookRows` (side, collection, eyebrow, title,
  caption, `productSlugs` (one to four), image; one row per collection), `fittingsTile` (eyebrow,
  title, line, link, image), `fittingsTileHiddenIn` (collection keys), `empty` (the heading, each
  side's sentence around a category's name, the one-side sentence of SIDES.md §6, New in's line, the
  Sale's heading and line; `emptyWordsOf` gives the starting words for a value stored before it).

Every check before saving applies (schema limits, facts, the house serif with no amounts, links, alt
text, the description's 160 characters); besides: each product address must be in the shop
(`shopProductSlugs()`), each journal pick must be a published story (copy check kind `story`), a
piece, gift or story only once, one look row per collection, and the chalk word must be one of the
headline's words. Problems come back by path (`gifts.1`, `journal.0`, `headline.chalk`,
`lookRows.2.productSlugs.0`).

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
| The look | pieces not shown leave it; one left: "Shop the Ink Coat"; none: the caption stands alone. The caption's model line comes from the first piece shown | `shownPicks`, `heroModelLine` |
| The primary button | "Shop new in" to the side's New in, so the page keeps its one filled button | `primaryLink` |
| The secondary link | left out (the button stands alone); with one side open, the one-side link when written | `secondaryLink` |
| The photograph beside Shop by category | the newest piece shown in the first category of the index that holds one, cropped at the centre; with none, the index takes the full width | `homePicks` (`featureStandIn`) |
| The gifts | the first two shown; 2: as built; 1: two equal halves (each full width on phones); 0: the heading and lines beside the gift card. No "Women and men" above a card while one side sells | `giftsForm`, `giftKicker` |
| Shop by fabric | 4 or more: as built; 2 or 3: the heading and a note in the columns the swatches leave from 768 px; 1: the same, the note beside the swatch on phones | `fabricsForm`, `FABRICS_NOTE` |
| The journal band | chosen stories shown, in order (one not shown is skipped, so the next leads), topped up with the newest to four; none chosen: this side's newest leads, then the next three; one story alone takes the band's width beside its words from 1080 px. While one side sells, every kicker is the story's category | `journalBand` |
| A collection's look row | pieces not shown leave it; none left: no row, the grid runs on; the model line from the pieces left | `LookRow` with `shownPicks`, `lookModelLine` |
| An empty category | the one-side sentence while the shop sells only its side ("We have no tailoring in the shop yet.") | `emptyCollection` |

The paragraph and second link take their "Wording for one side" through `oneSide(…, scopeOf(settings.sides).state)`;
with both sides open everything reads as stored.

**Office screens** (content.view to read, content.edit to change; drafts through the engine with
`saveDocumentAction`, `publishDocumentAction`, `discardDocumentDraftAction`, `restoreDocumentAction`:
no new actions were needed):

| Screen | What it does |
|---|---|
| `/admin/site/home` | The two home pages and the bands they share, each with where it stands (on the shop, draft waiting), its last change and View |
| `/admin/site/home/women`, `/men` (`HomeEditor`) | The page's parts in the order the shop shows them: the photograph at the top and the phone's (PhotoPicker, `CropPicker` with the frames it is shown in, "Use the photograph above on phones too"), the line under it, the look (ProductPicker); the headline, its chalk-marked word chosen from the headline's words (`ChalkChoice`, refused when the word has gone) with the headline drawn as the shop marks it, the paragraph and its one-side version, the button and second link (LinkField) and its one-side version (`OneSideDisclosure`, "While the shop sells women only"); the photograph beside Shop by category with its crop; the gifts with "The band shows the first two on sale." and what the band shows now; the journal band ("The newest four" or chosen stories, up to four, from the published stories, with what the band shows now, `JournalPicks`); the title and description with a search-result likeness and the description's count. The bands edited elsewhere are named in their place, linked. FactsMenu and CopyNotes; DraftBar with Preview; VersionHistory |
| `/admin/site/home/bands` (`BandsEditor`) | The gifting band (shown or not, title, first line, the row's words, note), the atelier band (photograph with crop, caption, title, paragraph, the three details, the services line) and Our services (title, sentence, the two links' words, the three rows' names and lines, each saying the page it opens); Preview opens the Women page with the draft |
| `/admin/site/collections` | Every collection of each side (its categories from the database, hidden ones marked, then New in and Sale) with its introduction's first words, whether it has a look row and the fittings tile; what a waiting draft changes; the shared words |
| `/admin/site/collections/[side]/[slug]` (`CollectionEditor`) | One collection: its introduction (links allowed), its shop-the-look row (add, remove; eyebrow, title, caption, pieces, photograph, what shows now), the fittings tile here or not, and its empty words as the shop would say them. The collection words are one document, so the draft is shared: the editor names the other collections whose changes wait in it, and problems that belong to another collection (a piece taken off the shop) are listed with where to change them (`problemsElsewhere`) |
| `/admin/site/collections/shared` (`SharedEditor`) | The fittings tile's words, link and photograph, and the empty-collection words (with each side's one-side sentence) |
| `/admin/preview/home/[side]` (`?from=bands`), `/admin/preview/collections/[side]/[slug]` (`?from=shared`) | The shop's `HomeView` and `CollectionView` with the drafts (home page and bands together), facts from `readStoredSettings()`, shown as the shop sells now |

The editors are fed by src/server/admin/site/home-editors.ts: `loadHomeEditor(side)`,
`loadBandsEditor()`, `loadCollectionsOverview()`, `loadCollectionEditor(side, slug)`,
`loadCollectionsSharedEditor()`, `officeCollections()`, `journalBandChoices()`; a value stored
before a field existed is opened with what the shop shows in its place (`homeWithDefaults`,
`bandsWithDefaults`, `collectionsWithDefaults`), so saving it changes nothing on the shop.
`collectionsChanged(a, b)` says which collections a draft changes (compared by value: the database
keeps an object's keys in its own order, so never compare stored documents as JSON text).
Shared pieces: `Part`, `Between`, `OneSideDisclosure`, `ChalkChoice`, `HeadlinePreview`,
`JournalPicks`, `SearchPreview`, `markEdited` (site/home/parts.tsx); `CropPicker` (src/ui/admin).

**Publishing shows at once: the route's shared shell.** A route with `generateStaticParams` has,
besides each page (/women, /women/coats-jackets), one shell Next.js shares between its addresses
(/[side], /women/[category]). When a publish expires a page's tag, the next visit finds that page
gone from the cache and, with Partial Prefetching on, is answered from the shared shell while the
page is rebuilt behind it; the shell keeps the cached reads of the build (its "resume data"), and
those are dropped only for tags expired in the same request. So a shell without the document's tag
stays valid and the first visit after a publish shows the words of before (the second the new
ones). The announcement never showed this because `site:settings` is read by the layout, so every
shell carries it. The fix is at the source: the pages read their words **together with the address**
(`Promise.all([params, …])`), not after it, so the shells carry the tags too:
`/women/[category]` and `/men/[category]` carry `site:doc:collections`; `/[side]` carries
`site:doc:home.women`, `site:doc:home.men`, `site:doc:home.bands` and `site:stories` (`homeContent()`
in src/server/site/home.ts reads both sides' documents, the bands and the stories shown). The written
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
`swatch_alt` (null reads "Loden, close up", as the shop always said), `one_side` (`FabricOneSide`:
"Wording for one side" for "Used for" and the description, SIDES.md §9, §12.2), `version`,
`updated_at`, `updated_by`; an index on `newsletter_subscribers.consent_at`. The migration also
gives Irish linen its Men-only "Used for" ("Shirts", SIDES.md §9), as the seed does
(src/server/data/catalogue.ts). Audit entities: `category` (id), `fabric` (address), `subscriber`
(the masked address, or `list` for a download).

**On the shop** (every read cached in the static shell):

| Read | What follows the office |
|---|---|
| `getCategory(side, slug)`, `getCategories(side)` (src/server/catalog.ts, tag `catalog`) | A hidden category is left out: its collection answers 404 (`getCollection` returns null), and it leaves Shop by category, the mega menu's category panels, search's category columns and the sitemap. Order is `sort` then id. Its products stay on sale through their own pages, New in, Sale and search; `getProduct()` gives `category.shown`, so a product page's breadcrumb (`productCrumbs`) leaves the hidden collection out instead of linking to a 404, and "You may also like" drops its "All …" link. |
| `readCollectionSlugs()`, `readHiddenCollectionPaths()` (src/server/listing-paths.ts, uncached) | The proxy's collections list leaves hidden categories out, so their addresses answer a real 404 at once; a category added answers 200 at once (the collection page renders on its first visit: `generateStaticParams` lists the categories at build time, dynamic params do the rest). |
| `getSettings()` (tags `site:settings`, `site:categories`) | The menus without any link to a hidden category's collection (`menusWithout`, src/lib/site/catalogue.ts); the stored menus keep the links, so showing it again brings them back. |
| `getFabrics()` (tags `catalog`, `site:settings`) | Order, words, swatch (built-in or from the library, with its size and description) and "Used for" and the description in the wording for the sides open now (`fabricWording`; as stored with both open). /fabrics, /fabrics/[slug] (a fabric added renders on its first visit), Shop by fabric, the mega menu and search read it. |
| `readEditorialPathsWithSides()` | Each fabric page with the side of all its active products (Loden: men; Irish linen, with nothing on sale, and a fabric with pieces on both sides: null), so the proxy answers a fabric only a closed side uses with the closed-side page. |
| `getSizeCharts()` | The size guide page (`sizeChart` sections) and, through the product page (`SizeHelp.charts`), the size guide drawer, its size finder and the lines under the size buttons (`conversionLine`, `sizeRangeLine`, `usualSizeOptions`, `sizeGuideTable` take the charts; `STARTING_BODY_CHARTS` for the styleguide and tests). The product page reads them together with its address (`Promise.all([params, getSizeCharts()])`), so the shared shell `/products/[slug]` carries `site:doc:size-charts` and the drawer shows a saved chart on the first visit after it (read after the address, the first visit drew the old chart; see "Publishing shows at once: the route's shared shell" above). |
| Root layout (src/app/layout.tsx) | `appearanceStyle(settings.appearance, getDyeBook())` on `<html style>`: only the named colours, house face and wordmark spacing that differ from tokens.css, so the starting appearance sets nothing (no `style` attribute) and every page is exactly as before. `generateViewport` gives `themeColor` the page background (`themeColourOf`). |

**The appearance, how it works.** `getDyeBook()` (src/server/site/dye-book.ts) reads tokens.css
itself once per process (`dyeBookFrom`: each named colour, which named colour each role uses, the
wordmark's spacing), so tokens.css stays the one place colours are written; the file is traced into
the server build. If it cannot be read the shop shows tokens.css as built and the office refuses to
save a palette it cannot check. tokens.css declares its tokens on `:root, [data-palette]`: the
office's frame carries `data-palette="office"` and so keeps the starting palette and face whatever
the shop's, and a staff preview (`PreviewFrame`) and the editor's preview panel carry
`data-palette` with the shop's values. The house face is `--font-house-face`, which the layout points
at `--font-house-<key>`; the four faces of the Reskin board (`HOUSE_FACES`, src/theme/faces.ts) are
loaded with next/font: Baskervville in src/theme/fonts.ts as before (preloaded), the other three in
src/theme/house-faces.ts (never preloaded; the browser fetches one only when a page uses it). The
root layout imports house-faces.ts **after** globals.css on purpose: Turbopack merges stylesheets by
import order, and with the three faces imported beside Baskervville the shop's globals.css moved
behind a chunk of component styles, so a rule of the same weight in globals.css (the focus ring)
began to win over a component's (the search field drew a second ring). Imported last, they leave
every stylesheet the shop had in its place: production builds before and after the faces were added
render every shop page pixel-identical with the starting appearance; check it again after adding a face.

The engine refuses a palette that fails a pair of DESIGN.md §4.3 (`appearanceProblems`, the check of
tests/unit/theme.test.ts) on saving and on restoring (`documentRefusal` in
src/server/admin/site/documents.ts), each pair said beside the colour that was changed: "Muted text
on the page background is too faint to read: 3.9 to 1, it needs 4.5 to 1."

**Size charts, measurements of the shop's own.** Each chart keeps its own columns (the size finder
and the size lines read them) and may take up to three more (`extra.<chart>`: a name and cm or in;
each row's numbers in `more`), checked by name (not one of the chart's own, not twice) and number
(one for every size, within reason). The size guide page adds them after the chart's columns (the
women's chart in the table's unit, the others with the unit beside the name: "Sleeve (cm)"), the
drawer after the body measurements, in the unit chosen. The starting charts have none, so they read
as before.

**Office** (src/server/admin/site/categories.ts, fabrics.ts; src/server/admin/newsletter.ts; every
function checks the permission itself, writes in one transaction with its audit entry, then expires
the tags and path lists):

| Function | Permission | What it does |
|---|---|---|
| `listOfficeCategories()`, `getOfficeCategory(id)`, `categoryLinks(category)`, `menuLinksTo(path)` | content.view | Every category by side and order, with its products (any status) and items on sale; where its collection is linked from |
| `addCategory(actor, input)` | content.edit | Name, address (`categoryAddressProblem`: its form, New in and Sale, an address the side has, hidden ones included; one addition at a time), description, shown or hidden; "Add to the menu" saves the side's menu through the engine (`settings.menus`, versioned and audited; `menuWithCategory` puts it after the side's last category link). Expires `catalog`, `site:categories`, the proxy's `collections` |
| `updateCategory(actor, id, input, version)` | content.edit | Rename, describe; a menu link that read the old name follows; a stale form is refused with who saved |
| `setCategoryHidden(actor, id, hidden)` | content.edit | Hide or show (no version: pressing twice does no harm) |
| `moveCategory(actor, id, 'up' \| 'down')` | content.edit | Within its side; the side keeps the places in the shared order it had |
| `removeCategory(actor, id, version)` | content.edit | Refused while products use it ("Coats & jackets cannot be removed: 5 products are in it…", counted again inside the transaction under the category's lock) or a page, story or home page links to it; its menu links go with it |
| `listOfficeFabrics()`, `getOfficeFabric(id)`, `fabricFormValue(fabric)` | content.view | Every fabric in order with the products made in it |
| `addFabric`, `updateFabric(…, version)`, `moveFabric`, `removeFabric(…, version)` | content.edit | `fabricSchema` (name, origin, weight, description, used for, swatch with its description, wording for one side) and the copy checks; the address checked (`fabricAddressProblem`); removal refused while a product is made in it (naming them) or a page links to it; expires `catalog` and the proxy's `editorial` |
| `photographUsage()` (usage.ts) | | Counts each fabric's swatch ("Loden (fabric swatch)"), so the library says where and refuses to remove it |
| `listSubscribers(filter)`, `subscriberCounts()`, `exportSubscribers(filter)` | newsletter.manage (the screen and route check) | Search by part of the address and by the day they signed up (India), who receives it, who left, everyone; counts (receive it, last 30 days, left) |
| `removeSubscriber(actor, email)` | newsletter.manage | Deletes the address, audited masked ("pr•••@example.in") |

**Actions** (each checks the permission, then the function checks again; results are `SiteResult`
or `AdminResult`): src/app/actions/admin/site/categories.ts `addCategoryAction` (`side`, `name`,
`slug`, `description`, `shown`, `addToMenu`; the result carries `id` and `path`),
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
| `/admin/categories` | everyone reads; managers and owners change | Women, Men and the pieces for both, each category with its address, whether it is on the shop and its items, Up and Down; Add a category |
| `/admin/categories/new` (`?side=men`) | managers and owners | Side, name, address (worked out from the name, checked as typed, fixed once added), description, "Show it on the shop now", "Add to the Women menu" |
| `/admin/categories/[id]` | as above | Name and description (Save in the bar, conflict notice); the address; On the shop (Hide from the shop, asked first, saying what happens and which pages link to it in their words; Show on the shop; while it is hidden, a note naming the pages, stories and home pages whose words still link to it, each linked to its editor, as those links lead to “not found”); its products, linked to Products filtered by it; Remove (asked first; or why not, with the link to move its products); its changes. The product editor's category list and the Products filter mark a hidden category “(hidden from the shop)” (`productFormOptions()` carries `hidden`). |
| `/admin/fabrics`, `/admin/fabrics/new`, `/admin/fabrics/[id]` | as above | The list with swatches and Up and Down; `FabricEditor`: name and address, woven in, weight, description, what we make from it, the swatch (`PhotoPicker`, upload in place) with its description, "Wording for one side"; the products made in it; Remove (asked first, or why not); its changes |
| `/admin/size-guide` | as above | `SizeChartsEditor`: each chart a table (on phones each size a group of labelled cells), a size added, moved or removed (Undo), measurements of the shop's own added, named, measured in cm or in, removed (Undo); every cell checked as it is left, the problem beside it; versions with Restore |
| `/admin/settings/appearance` | everyone reads; owners change | `AppearanceEditor`: the colours in four groups, each a swatch, its name, where it shows in the shop's words (`ROLE_WORDS`) and a colour input, "Back to the starting …" and "Restore the starting colours"; the contrast check of every pair, live; the house typeface, each face shown in itself; the wordmark's spacing; a preview of the shop's parts in the edited palette (sticky from 1080 px); versions with Restore |
| `/admin/newsletter` | managers and owners (assistants are sent to the no-access page) | Counts, Download (the list as filtered), search by address and dates, who receives it, who left; Remove, asked first; the empty state |

**The fabric pages by count** (SIDES.md §9, decision 30; `fabricIndexForm`, `otherFabricsForm`,
`fabricIndexSizes`): /fabrics from 1080 px keeps today's auto-fill for five or more, gives three or
four that many equal columns, and puts one or two in the first columns of a three-column grid with the
closing line beside them; "Other fabrics" on a fabric's page takes the short form (heading, note and
"All fabrics (n)" in the columns the swatches leave) for one to three. Four other fabrics keep the
auto-fill row as built: decision 30's four equal columns would change the starting content's pages at
1440 px, so `otherFabricsForm` gives four equal columns only while one side is open (`designed`).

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
| `name`, `wordmark`, `description`, `titleLine`, `oneSide` (the description and title words while one side is open), `season`, `office.name` | Settings, Store details | |
| `legalName`, `registeredOffice`, `gstin`, `upiPayee`, `clientServices` (phone, email, hours), `grievanceOfficer`, `atelier` | Settings, Contact and legal | the call and WhatsApp links follow the telephone, written once (`telHref`, `whatsappHref`; the phone menu's WhatsApp link in store.ts too); the seller's GST state follows the GSTIN's first two digits (`sellerStateCode`) |
| `policies.*` and every `standIn` promise in src/content/facts.ts | Settings, Policies | amounts in paise |
| `delivery.*`, the express cities phrase | Settings, Delivery | |
| `announcement` | Site, Announcement | live on the shop |
| `nav`, `services`, `menuLinks`, `popularSearches`, `footer` | Site, Menus and footer | |
| tokens.css named colours, `--tracking-wordmark`, the house face; `themeColor` follows the ground | Settings, Appearance | |
| src/content help, legal, house pages | Site, Pages | |
| src/content/journal.ts, `journalIndex` | Site, Journal | |
| src/content/campaign.ts (campaigns, gifting, atelier, services) | Site, Home pages | Our services was written in the home page's code on main; its words are now `home.bands.services` |
| src/content/collections.ts | Site, Collections | |
| src/content/size-charts.ts | Catalogue, Size guide | the size guide page (`sizeChart` sections) and the size guide drawer on product pages; measurements of the shop's own are added in the office |
| the catalogue's categories and fabrics (seeded from src/server/data/catalogue.ts) | Catalogue, Categories and Fabrics | tables of their own, not documents |

**Fixed in code**: `storageKeys`, `locale`, `currency`, `timeZone`, `orderPrefix`, `returnPrefix`,
the wording of customer messages and invoices, the size systems, the woven labels, the kinds of
journal story, the four house typefaces and the interface face, and the four fixed pages; the reasons
are under "Store settings, live everywhere" above. Every other value in the table is live.

## Women and Men (spec/SIDES.md)

The shop sells women's clothing, men's clothing or both: `settings.sides`, turned in Catalogue,
Women and Men. With both sides on every read below returns exactly what it did before a side could
be turned off; with one off, a first-time visitor cannot tell the shop ever had two.

| What | Where |
|---|---|
| The model, pure and unit tested: `scopeOf` (both, Women only, Men only, with `open`, `only`, `closed`), `isSideOpen` (unisex in every state), `sellableSides`, `listedSide` (a unisex piece under the side open), `homeSide`, `sideOfPath`, `linkIsOpen` (the link guard), `searchTerms` (§8.1), `shownIn`, `oneSide`, the 404 and closed-side words, `breadcrumbRoot` ("Home" with one side) | `src/lib/sides.ts` |
| The scope the shop reads: `getShopScope()` (`'use cache'`, tags `site:sides` and `catalog`; no cookie, so it is in every static shell). Server Components pass `scope` down; Client Components get it from their server parent | `src/server/site/sides.ts` |
| When the sides last changed (`getSidesChanges`: the sitemap's `lastModified` for a side back on, "Last updated" on the privacy and cookie pages) | `src/server/site/sides.ts` |
| The proxy's read, straight from the database, kept a minute and read again at once after a change on this server | `src/server/sides-paths.ts`, `src/proxy.ts` |
| The toggle, the dialogs' numbers, "Worth reading again" | `src/server/admin/site/sides.ts`, `src/app/actions/admin/site/sides.ts`, `src/lib/admin-sides.ts`, `src/lib/sides-scan.ts` |
| The page cache's guard for the toggle and every publish | `src/server/page-cache.cjs` (src/server/admin/README.md, "The sides and the cache") |

**The sellable rule, at the lowest layer (§2.4, §2.5).** A product is on sale while it is active and
its side is open; the unisex Driving Gloves while either side is. It is applied in one place per
kind of read, never in page code: `sellableWhere(scope)` in src/server/catalog.ts (`listProducts`,
`searchProducts`, `getProduct`, `getProductSlugs`, `getCategories(side)`: none for a closed side,
counts with the unisex pieces; `getFabrics`: a fabric whose active pieces are all the closed side's
is hidden, one with none stays), src/server/listing.ts (`getCollection` null for a closed side, the
listing items, `countSearchResults`, `searchesThatFind`), src/server/related.ts (Complete the look
needs two pieces, a lone one leads You may also like; with one side open You may also like is
topped up with that side's newest and its "All …" link needs another piece; `railRules(scope)` is
the one switch, off with both open so the rails are as built), `isProductShown` and `isStoryShown`
(src/lib/site/shown.ts) for every editor's pick, the cart (`loadCart` splits `lines` from
`unavailable`; totals and the payment limits from `lines` only; an archived or draft product
keeps the handling it always had, among `lines` until checkout refuses it, so with both sides open
the bag and the wishlist are exactly as they were), the wishlist (`getWishlistEntries` with
`sellable`; a heart pressed on a page drawn before the change changes nothing, starts no session and
so leaves the page as it is, saying "This item is no longer available.", `toggleWishlistChange`;
`addToWishlist` saves only a piece on sale, `sellableWhere`, so neither a draft nor an archived piece
can be saved by its id, and Move to wishlist keeps such a piece in the bag),
the live stock of a look or a story (`getVariantStock`), Notify me (refused for a closed side's
piece and for a draft, which answers as an id that does not exist and sends nothing, so an unreleased
piece is never named to anyone; an archived piece's request waits as it always did), `notifyBackInStock` (a closed side's requests wait), `placeOrder` (the
expected lines of §13.3 and the in-transaction guard, which reads the sides in the transaction) and
`messagesReadyToSend` (a back-in-stock message for a piece off sale stays queued). Each cached read
takes the scope's **state as part of its key** (`listProductsIn(filter, state)`…), so an entry worked
out in one state never answers for another. Reads that are deliberately not filtered:
`getProductForOrder` (after-sales: return exchanges, order lines' alterations, invoices),
`getAllProductSlugs`, `getCollectionParams({ everySide: true })`, `listStories({ everySide: true })`
and `listFabrics(BOTH_OPEN)` (every `generateStaticParams`, so a shell exists for every address
whatever the state and turning a side on needs no rebuild, §18.3).

**Search with one side open (§8.1).** The open side's words ("women", "women’s", "ladies"…) are
dropped from the query; a query of nothing else lists every piece on sale. The closed side's words
are kept, so "men’s coats" in a women's shop finds nothing (and does not name the side off). With
one side open a piece is also found by its category's name (`searchVector`), so "women’s coats"
finds the coats & jackets, as the category row "Women’s coats & jackets" did. With both open search
is as built.

**Addresses (§17, §18.2).** The proxy answers `/` with a 307 to the side open (the cookie ignored,
the query kept); an address of the closed side (its home and everything under it, an active
product of that side, a story for it, a fabric only it uses) is answered with the shop's 404 page
(`/_not-found`) and the request header `UNAVAILABLE_HEADER` naming the side: a 404 from the first
byte, and while a side is off the 404 draws its words for each request (`NotFoundForRequest` in
src/ui/NotFoundBody/request.tsx, used by src/app/not-found.tsx and by src/app/(shop)/not-found.tsx
for notFound() in a shop page), in the same response behind a placeholder of the same height ("This page is not available. We are not selling
men’s clothing at present.", or the ordinary words for an unknown address); with both sides open the
404 page is static, exactly as it was. (A page that calls notFound() while it is prerendered gets a
shell only the browser fills in, so a route of its own for the closed-side page was not used.) A
request still carrying the side cookie has it deleted. The proxy's product and editorial lists carry each address's side
(`readProductPaths`, `readEditorialPathsWithSides`), so one read tells a closed address from an
unknown one. The header is the proxy's own: one a browser sends is dropped before any page reads it,
so no visitor can make an unknown address claim a side is off. A Server Action posted from a page
of the closed side drawn before the change is not rewritten (it answers for itself, "This item is no
longer available."), but carries the header, so a page drawn again after an action that changed
something (its product page's notFound(), drawn by src/app/(shop)/not-found.tsx) is the closed-side
page too (`closedSideAction`); the tab keeps the shop's own title until the next page load. Pages check too (§18.3): `/[side]` and the collection, product and story reads give
nothing for a closed side, so another server within its minute shows at worst the ordinary 404.
The sitemap lists the side open only, a side back on dated when it came back; robots.txt never
changes; the default share image is the men's hero with Men only (`defaultShareImage(sides)`).

**Written words.** Pages and stories carry "Show this when the shop sells" and "Wording for one
side" (above); `publishedPages()` and `listStories()` also take out what a closed side hides
(`pageWithoutClosedSide`, `storyWithoutClosedSide`: its products' sections and own photographs, the
links to its addresses with their words kept). The store's description and default title,
`{{sidesPhrase}}` and `{{clothingPhrase}}`, a fabric's "Used for" and the home pages' paragraph and
links take their one-side wording; the starting content reads correctly in all three states
(tests/unit/sides-content.test.ts).

**Caches (§18.1).** The toggle expires `SIDE_TAGS` (src/server/admin/shop-cache.ts: `site:sides`,
`catalog`, `stock`, `site:settings`, `site:categories`, `site:pages`, `site:stories` and every
document's tag) and the proxy's lists at once, then `refresh()`. Every page reads `getShopScope()`
or settings through the root layout, so every shell carries a tag the toggle expires;
tests/e2e/sides-core.spec.ts proves on a production build that the first request for every route
family after the toggle shows the new state, both ways.

**What a visitor sees with one side open (SIDES.md §3 to §16).** The shop's state reaches every
surface as `scope` (Server Components read `getShopScope()`; the shop frame hands it to Client
Components through `ShopScopeProvider`, src/ui/SideSwitch/side.ts, read with `useOnlySide()`). With
both sides open every surface below is exactly as built; the short layouts and the dropped side
words apply only while `scope.only` is set. One later exception: the product page's Complete the
look follows the short-row rule in every shop, so three pieces on a phone never leave a lone card
beside an empty column (`railPlan('look', count)` without `designed`).

| Surface | With one side open | Where |
|---|---|---|
| Header from 1080 px | no Women / Men switch; Search takes its place at the start of the row (200 px), the end keeps Account, Wishlist, Bag; the wordmark is a plain link to the side open, also in the static shell; the navigation placeholder holds the open side's menu | src/ui/SiteHeader |
| Navigation row, mega menu, phone menu | the open side's menu, labelled "Shop"; the fabric column lists the fabrics /fabrics shows; the phone menu has no switch and its sections start 12 px under the search field | src/ui/MegaMenu, src/ui/MobileMenu |
| Phone switch under the header on the homes | not rendered; the campaign photograph starts at the header | src/ui/SiteHeader (`HomeSideSwitch`) |
| Search dialog and /search | one category list without the side's name: two columns from four rows, one ruled column for three or fewer (`searchCategoryForm`); "New this week" below three pieces as compact rows (`newThisWeekForm`); popular searches that find nothing are left out (`searchesThatFind`); the page's lede and description name no pair of sides (`searchLede`, `searchDescription`) | src/ui/SearchDialog, src/app/(shop)/search, src/lib/rails.ts, src/lib/sides.ts |
| Home | no gift kickers; gifts, fabrics and journal bands by count; category kickers; stand-ins for hidden picks | src/app/(shop)/[side]/HomeView.tsx, src/lib/site/home.ts |
| Collections | "Home" as the first crumb; the empty sentence without the side ("We have no tailoring in the shop yet.") | src/app/(shop)/[side]/[category], `breadcrumbRoot`, `emptyCollection` |
| Product rails, wishlist and confirmation rails, Shop the story | the short-row rule (§7.1): `railPlan(kind, count)` gives each width's form (as built, first card across both phone columns, Shop the story in two tablet columns where three would leave its last row short, heading across the free columns, New in's single form, two halves), the heading's span and the cards' `sizes`; `railSection(plan)` (src/ui/RailForms) gives the section its classes | src/lib/rails.ts, src/ui/RailForms, src/app/(shop)/products/[slug], src/app/(shop)/wishlist, src/app/(shop)/order/[number], src/app/(shop)/journal/StoryArticle.tsx |
| Journal | the category as every kicker (`journalLabel`, `storyKicker`); the index's tiles by count (`journalGrid`); Shop the story by count, with Read next as the band when nothing of the story is on sale | src/ui/StoryCard, src/lib/journal-grid.ts, src/app/(shop)/journal |
| Fabrics | /fabrics in three or four equal columns for three or four fabrics (`fabricIndexForm`); "Other fabrics" in the home band's short form for one to three, and in four columns for four (`otherFabricsForm(n, { designed })`) | src/lib/site/catalogue.ts, src/app/(shop)/fabrics |
| Size guide | the open side's sections and headings (the starting content's conditions) and captions without the side's name (`sizeChartTable(…, state)`) | src/content/help.ts, src/lib/site/size-charts.ts |
| 404 and the closed-side page | New in, the first category with items, Gift cards, client services; the closed side's addresses get "This page is not available" with status 404 | src/app/not-found.tsx, src/ui/NotFoundBody, `notFoundLinks`, `closedSidePage` |
| Bag drawer, bag page | lines of the side that is off in a quiet "No longer available" group after gift wrap, with Remove only, never counted or charged; announced once when a line has just become unavailable; "Shop new in" for an empty bag | src/ui/NoLongerAvailable, src/ui/BagDrawer/parts.tsx (`UnavailableLines`, `useJustUnavailable`), src/app/(shop)/bag |
| Checkout | "Not included: the Reading Coat, which is no longer available…" under the folded summary bar below 1080 px and under the order summary from 1080 px; the refusal on Pay with the new total (§13.3) | src/app/(checkout)/checkout/CheckoutForm.tsx, src/lib/no-longer-available.ts |
| Wishlist | the group below the grid (one, two, three columns), the guest line keeping its "saved" wording, "Shop new in", the rail from the side open by the short-row rule | src/app/(shop)/wishlist |
| Account | one "Shop new in" link with no orders; order lines of hidden pieces as plain names | src/app/(shop)/account |

Two choices keep the shop with both sides open exactly as it was, where SIDES.md asks for a change
in every state: the rails' short forms and "Other fabrics" in four columns apply only while one side
is open (`designed: scope.only !== null`), and popular searches are filtered only then.

**Differences from main with both sides on, on purpose.** Finished returns on the order page
(/account/orders/[number]) name their pieces as the return card above them and the Account board do:
"Return RT-0119: ₹12,800 refunded for the Atelier Shirt on 24 October.", "exchanged the Pinafore and
the Atelier Shirt" (main wrote "The Atelier Shirt" and joined several names with commas). Both use
`piecesInSentence` (src/lib/order-summary.ts). The wishlist heart on product cards (collections, New
in, Sale, search, the rails on home, product, fabric and journal pages, the wishlist) sits on the
photograph's top-right corner as the boards show it: on main it could fall under the card, 56 px
lower, depending on which stylesheet a build loaded last (`.heart.heart` in ProductCard, as
SearchDialog's `.cardHeart`), so every page with cards is that much shorter per row of cards. The
atelier band's photograph is described as "A tailor threads a needle at a work table, a tape measure
around the neck" in every state (SIDES.md §3 and §5: no pronoun for people not wearing the clothes;
main said "around her neck"). The bag page carries an empty, visually hidden live region for the
"no longer available" group (`NoLongerAvailable`), so a piece taken off the shop is announced; it
shows nothing.

## Tests

| File | What it proves |
|---|---|
| `tests/unit/site-cfound.test.ts` | Every schema accepts the starting content; the starting content stored with token facts, resolved with the starting settings, deep-equals today's pages, stories, journal page, home pages, bands, collection words and settings; facts cover every value of src/content/facts.ts (`facts` and `standIn`) and follow the settings; withFacts and the unknown-fact checks; the copy checks (problems and notes) and that the starting pages and stories pass them; the contrast check; versions in words; the photograph resolver; the editors' helpers |
| `tests/integration/site-cfound.test.ts` | The engine per role against a real database: the announcement's action as each role, conflicts (documents and pages), drafts, publish, discard (a story's draft discarded leaves it as published), restore, audit entries, cache tags expired, the proxy's lists (pages and stories opened and closed at once), removal refused while linked or offered, the checks before saving, a stored value that fails falling back, the photographs library (upload, search, name, description and credit changed by a manager and refused to an assistant, "Photograph by" under it on the home pages, in use not removable), `loadStartingContent` (empty tables, only what is missing, never over a change, reset) and `scripts/setup-db.ts` against a database that already has products |
| `tests/integration/setup-db.test.ts` | Every deployment's `scripts/setup-db.ts`: a shop that started with an empty catalogue (`SEED_SAMPLE_DATA=false`, its first owner from `ADMIN_EMAIL`) keeps its owner, its audit log and the owner's changes on the next deployment, never loaded with sample data; sample data only into a brand-new database, never the sample staff; the starting seller and return window stored with orders that have none, once, and never over an order's own; the seed refusing to run with NODE_ENV=production or VERCEL set |
| `tests/e2e/site-cfound.spec.ts` | On a production build, at 1440 and 390 px: the announcement changed in the office and seen on the shop at once, turned off and on, restored; two editors and the conflict refusal; a photograph uploaded, picked and removed; the grouped navigation per role (an assistant reads but cannot change; a manager has no settings or staff); a staff-only preview of a draft |
| `tests/unit/site-csettings.test.ts` | The pure functions with settings passed in: express where the prefixes say at the fee set, the cut-off hour, zones and days; EMI from the smallest order over the months and rate set; the UPI, cash-on-delivery and EMI limits; the GST state from the GSTIN (CGST + SGST or IGST, the seller kept with an order); refund dates by the window set; the product page's delivery, returns and cash-on-delivery words; the store's name, company and courier in metadata and structured data; the description and default title per open side; the side facts; the settings forms both ways (rupees, rates, months, lists) for every screen, problems under list fields; which facts follow a setting |
| `tests/integration/site-csettings.test.ts` | Every settings screen saved per role (owners; managers and assistants refused) and the menus (managers and owners); problems under their fields with nothing saved; rupees as typed; every menu link checked, an unknown fact refused; the conflict refusal naming who saved; restore as a new version; the audit entry and `site:settings` expired; Pages that state this; checkout and order placement following a changed cash-on-delivery, UPI and EMI limit and the EMI months, the express fee and the gift note's length; express PIN code prefixes and standard days changed in Delivery, followed by the PIN check and order placement; Pay refused, with nothing reserved and the new total, when the express fee, a price or the bag changed while checkout was open, and cash on delivery when its limit was lowered; a new GSTIN for new orders only, each order keeping its seller and return window (and an order placed before they were kept, the starting content's); a gift note kept with the bag held to the length set now; messages with the store's name and courier now |
| `tests/e2e/site-csettings.spec.ts` | On a production build, at 1440 and 390 px: the cash-on-delivery limit raised and checkout offering it (then back, with the reason); client services' telephone changed and followed by the footer, the contact page and the WhatsApp links; a link added to the Women menu by a manager, in the static shell's navigation placeholder, the header and the phone menu at once; the express fee changed and followed by the product page's delivery check and words and checkout's order summary, then put back while the shopper is paying, and Pay refused with the new total; the store's name and wordmark changed and followed by the browser tab, the header (static shell) and the footer; a manager reads the settings but cannot change them; everything restored afterwards |
| `tests/unit/site-cpages.test.ts` | The shop's state (`scopeOf`, `shownIn`, `oneSide`, `shownWhenLine`, `normaliseShownWhen`); the starting content read as stored with both sides open, and the size guide's parts per side; a gallery left with one photograph; the side notes (headings left empty, photographs paired badly, words that pair the sides); the section editor's helpers (every kind fresh and refused until filled in, heading addresses, names and excerpts, plain storage of points and rows, table columns, products); Read next |
| `tests/integration/site-cpages.test.ts` | Pages and stories through the actions per role: a page added and published at once (facts filled in, the proxy's list, the office list), a second at the same address refused, a draft kept off the shop, the conflict refusal, restore as the draft, discard, removal and taking off refused while linked (saying where), then allowed; fixed pages never removed or unpublished; problems by section (a condition with nothing ticked, an amount in a heading, a missing page, an unknown fact); the shop's reads in each state (Women only, Men only: one-side words, parts left out, reading times); every starting page with its facts filled in; a story added as a draft, published, its side in the proxy's list, taken off and removed; the journal page's draft; the starting content's side settings |
| `tests/e2e/site-cpages.spec.ts` | On a production build, at 1440 and 390 px: a help page added and published (200 at once), linked from the footer through Menus and footer, refused while linked, unlinked, taken off (404 at once) and removed; a journal story with an uploaded photograph and a product, previewed as a draft, published onto the journal and its page, taken off and removed; the returns page given a fact from the facts menu and the live value seen on the shop, then restored; a legal page and a story changed and seen on the shop's very first visit after Publish (the office page kept from prefetching the shop), then restored; the journal's introduction changed on its own screen and seen on /journal, then restored; an assistant reads the pages and stories but cannot change them |
| `tests/unit/site-chome.test.ts` | The home and collection schemas accept the starting content (stored with facts and as shown) and values stored before the newer fields; the SIDES.md §5 starting values (the Women gifts list, the one-side paragraph and second link, the atelier alt, the gifting line); a piece, gift or story twice refused, one look row per collection; the chalk word (one of the headline's words, refused otherwise, marked where it stands whole); `isProductShown` and `isStoryShown`; the picks shown, `addressShown`, the primary stand-in and the second link by state; the journal band (default, chosen, skipped, topped up); the model lines; the gifts and fabric band forms by count; the empty-collection words by state; look rows for New in and Sale |
| `tests/integration/site-chome.test.ts` | The home pages, bands and collection words through the actions per role (an assistant refused; a manager's draft kept off the shop, published with its facts filled in, audited and its tag expired; the conflict refusal naming who saved; discard; restore as the draft); a product or story that does not exist and a chalk word not in the headline refused by field; a story the band offers kept from removal; the gifting line and switch for an older stored value; `homePicks` with the starting picks and with picks no longer shown (the look, the gifts topped up, "Shop new in", the second link left out, the photograph's stand-in or none, the journal band skipped and topped up); collection words drafted, listed as waiting, published, refused (a piece not in the shop, a second row, no pieces), the empty words with their one-side sentence, restored |
| `tests/e2e/site-chome.spec.ts` | On a production build, at 1440 and 390 px, every change seen on the shop's first visit after Publish (the office page kept from prefetching the shop): the women's headline and chalk word changed in a draft, previewed while the shop is unchanged, published onto /women; a journal story published in the office leading the home band at once; a collection's introduction and look row drafted, previewed and published onto /women/coats-jackets (the introduction is in the page but not shown on phones); the gifts list left with one gift and the band in two halves (stacked on phones); the empty-collection words changed in the collections' shared words and shown by a new category with nothing in it; an assistant reads but cannot change; everything restored afterwards through the office |
| `tests/unit/site-ccatalog.test.ts` | The size charts' checks in plain words on the cell that shows them ("Bust for size M must be larger than for size S.", ranges, each size once, numbers and whole numbers), the editor's cells both ways, measurements of the shop's own (named once, not after the chart's own columns, a number for every size, on the size guide page and in the drawer in the unit shown, removed and put back); the size lines, table and size finder following an edited chart; a category's address rules (its form, New in and Sale, the side's own) and its menu link's place; the menus without a hidden category's links, and a product page's breadcrumb without it; a fabric's form, its wording for one side, its address and swatch description; the fabric grids by count; the dye book read from tokens.css, every colour named with where it shows; the contrast refusal's wording by colour and pair; nothing set on `<html>` for the starting appearance, each change as a custom property, `themeColor` from the ground; the four house faces, only the starting one preloaded; the CSV file safe in a spreadsheet, the source in words, the masked address |
| `tests/integration/site-ccatalog.test.ts` | Each screen's permission per role and every action refused to an assistant (the appearance to a manager too); categories added (address refused as reserved, taken, malformed; an amount in the name refused), in the menu, the proxy's list, Shop by category and the product form at once, renamed (the menu link following, a stale form refused), hidden (404, menus, lists; products still on sale, their breadcrumb without it) and shown, reordered, removal refused while products use it and allowed with its menu links; fabrics added (address and fields checked), edited with one-side wording, reordered, their side in the proxy's list, a library swatch in use not removable from the library, removal refused while products use it, the page off the proxy's list at once; size charts refused out of order beside the cell, measurements of the shop's own checked, saved for the drawer, restored; the appearance refusing a faint palette beside its colour, refusing to restore a faint version, limited to the four faces and a sensible spacing, saved and audited; the newsletter searched by address and dates, counted, exported as a safe CSV by managers and owners (403 for assistants, 401 signed out, the download audited), a subscriber removed and audited masked; the audit entries and cache tags of each |
| `tests/e2e/site-ccatalog.spec.ts` | On a production build, at 1440 and 390 px: a category added with its menu link (New in's address refused as typed), given a product in the product editor, open on the shop (200) with its header link, hidden (404, the link gone, the product still on sale with its breadcrumb leaving the category out), its product moved back and the category removed (404); a fabric added with a swatch from the library, on /fabrics and its page (200), removed (404); a size chart's measurement out of order explained, a change and a measurement of the shop's own saved and seen in the size guide on a product page and the size guide page, restored; a colour and the page background changed and seen on the shop and in the browser bar's colour while the office keeps its own, a faint pair explained and refused, the house typeface changed and seen in the headline, the starting appearance restored (nothing set on the page); a manager reads the appearance but cannot change it; the newsletter list downloaded as a CSV file with a formula kept as text |

| `tests/unit/sides-model.test.ts`, `sides-content.test.ts`, `sides-office.test.ts`, `sides-sitemap.test.ts`, `sides-notfound.test.ts`, `sides-page-cache.test.ts` | The model and its rules, the starting content in three states, the office's words and numbers, the sitemap, the 404 words, the page cache's guard (src/server/admin/README.md) |
| `tests/unit/sides-surfaces.test.ts` | The short-row rule for every rail kind and count (forms, the heading's span, the cards' `sizes`; nothing changed with both sides open), the journal tiles by count, the fabric grids by count, search's lists by count, the search page's words, the size guide's captions and the journal's kickers |
| `tests/integration/sides-catalogue.test.ts`, `sides-customers.test.ts`, `sides-office.test.ts` | The sellable rule at every choke point, bags, wishlists, Notify me and orders with a side off, the toggle and its refusals |
| `tests/e2e/sides-core.spec.ts` | On a production build: addresses and status codes, the first request after the toggle on every route family both ways, the closed-side header refused from a browser, the bag refused on Pay and, once the rest is paid, the piece kept in the bag apart, a product page drawn before the change refusing Add to bag, the wishlist and Notify me in place and drawn again as the closed-side page after an action that changes something, search by the side's name, the office per role, axe and the keyboard on the office page and its dialog with a side off, a waiting Notify me request answered once when the side is turned on |
| `tests/e2e/sides-build.spec.ts` | The second job of SIDES.md §23.3, skipped in the ordinary run: a build made with Men stored off (`E2E_SIDES_STORED=women`, tests/e2e/fixtures.ts), Men turned on in the office, and the men's home, a collection, a product and the sitemap answering at once with no rebuild. Run it with `npm run test:e2e:sides-build` (`E2E_SIDES_STORED=women E2E_PORT=3210 E2E_DIST_DIR=.next-e2e-sides-build playwright test tests/e2e/sides-build.spec.ts --project=desktop`); the final check before merging runs both jobs |
| `tests/e2e/sides-surfaces.spec.ts` | On a production build, in each one-side state at 390 and 1440 px: the header, phone menu, search, home, a collection, product pages, the journal, fabrics, the wishlist and the bag walked, every visible word and link checked never to name or lead to the side that is off, the header balanced, the menu's rhythm, no row left with an empty column, no sideways scroll; the bag, checkout and wishlist groups with the other side's pieces |

A spec that changes site content puts it back afterwards, through the office (so the shop's cache
follows) or by clearing the draft it set.
