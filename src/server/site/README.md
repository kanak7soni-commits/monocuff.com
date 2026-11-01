# The site's content: how the shop reads it and the office changes it

Everything customers read that is not the catalogue (store settings, menus and footer, the
announcement, the home pages, the collection words, the written pages, the journal, the size charts,
the appearance, which sides are open) lives in the database and is edited in the office (CONTENT.md).
`src/theme/store.ts`, `src/content/*` and `tokens.css` are the **starting content**: what an empty
database is loaded with, and the fallback for any value that is missing or fails its checks. This
page is the contract the later assignments build on. Read CLAUDE.md, src/server/admin/README.md and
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
- `categories.hidden` (boolean, default false) for the catalogue assignment.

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
finds braces that make no fact. The settings that facts are worked out from (store, contact,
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

**Women and Men** (for the catalogue assignment): `settings.sides` is `{ women: boolean, men: boolean }`,
at least one true (the schema refuses both off), owners only. `getSettings().sides` reads it;
saving it expires `site:settings` and tells the proxy to reread its `collections`, `products` and
`editorial` path lists. Everything that follows a side being off (spec/SIDES.md) is that
assignment's to build on this flag.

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
| Photographs (`media.ts`) | `listLibrary({ q, kind })` (with where each is used), `getUploadedPhotograph(id)`, `getBuiltInPhotograph(src)`, `uploadPhotograph(actor, bytes, details)` (processPhotograph: 2,000 px JPEG, stored by src/server/storage), `updatePhotograph`, `removePhotograph` (refused while used) |
| Where things are used (`usage.ts`) | `whereLinked(href, except?)`, `whereStoryChosen(slug)`, `photographUsage()`, `whereUsed(src)`, `placesSentence(places)` |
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
makes a site address, since browsers read "/\\other.example" as another site), a site address with no page,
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
inside Suspense. Each provisional screen is `SitePlaceholder`: replace its page.tsx.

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
| home page journal band (`[side]/page.tsx`) | `listStories()`: this side's newest leads, then the next three | the data source only; the band's layout is the home pages assignment's |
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
carries `id` and `href`), `publishPageAction`, `discardPageDraftAction`, `unpublishPageAction`,
`removePageAction`, `restorePageAction` (+ `revision`; the result carries the restored `value` for
the editor); `saveStoryAction` (without `id`: adds at `slug`), `publishStoryAction`,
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

**What an order keeps.** Order placement (`placeOrder`) reads the same live settings checkout
showed: the express PIN codes and fee, the payment limits (UPI, cash on delivery, EMI and its
months), the gift note's length, the UPI payee. Each new order records the seller (`orders.seller`:
legal name, address, GSTIN and its state, from Contact and legal; migration
drizzle/0006_order_seller.sql) and its return window in days (`orders.return_days`), so a new GSTIN
or a shorter return window applies to orders placed after the change: the invoice, CGST + SGST or
IGST, the return request and the account's "Return by" keep what the order was sold under. Read
them with `orderSeller(order)` and `orderReturnDays(order)` (src/lib/invoice.ts), never from the
settings now: an order placed before they were recorded was sold under the starting content
(src/theme/store.ts), so those helpers give its values. A stored gift note longer than the limit now
is refused at placement, as a typed one is. Messages (src/server/messages.ts) name the store, client
services and the courier as they are now.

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
lookups that parse them depend on them). The proxy reads only these and the stored path lists. Two
places keep the starting content as a fallback rather than a live read: the global error page
(`src/app/global-error.tsx` replaces the root layout when it fails, perhaps reading the settings, so
it states the values the tab last showed, `lastKnownBrand()`, or the starting ones) and
`themeColor` in the root layout's viewport (Settings, Appearance; the appearance assignment's).

## Starting content and loading

`startingDocument(key)`, `startingPages()`, `startingStories()`, `startingSiteSettings()` build every
value from src/theme and src/content with **token facts** (`tokenFacts`), so what is stored says
`{{returnDays}}` where the page says 30. The menus store the WhatsApp link and the store's name as
facts. The appearance's starting colours are read from tokens.css by the loader.

`loadStartingContent(db, { reset })`: `npm run db:seed` resets every document, page, story and
version to the starting content; `scripts/setup-db.ts` (every deployment, Vercel included) adds
only what is missing (a document key with no row; the pages and stories once, when there are no
pages), independently of the catalogue, so a live database that already has products gets its
content on the next deployment and nothing staff changed is overwritten. Each value loaded is
version 1, "Starting content", in the history.

## Where each value lives (the inventory)

| store.ts / src/content | Edited in | Notes |
|---|---|---|
| `name`, `wordmark`, `description`, `season`, `office.name` | Settings, Store details | |
| `legalName`, `registeredOffice`, `gstin`, `upiPayee`, `clientServices` (phone, email, hours), `grievanceOfficer`, `atelier` | Settings, Contact and legal | `phoneHref`, `whatsappHref` follow the phone (`telHref`, `whatsappHref`); the seller's GST state follows the GSTIN's first two digits (`sellerStateCode`) |
| `policies.*` and every `standIn` promise in src/content/facts.ts | Settings, Policies | amounts in paise |
| `delivery.*`, the express cities phrase | Settings, Delivery | |
| `announcement` | Site, Announcement | live on the shop |
| `nav`, `services`, `menuLinks`, `popularSearches`, `footer` | Site, Menus and footer | |
| tokens.css named colours, `--tracking-wordmark`, the house face; `themeColor` follows the ground | Settings, Appearance | |
| src/content help, legal, house pages | Site, Pages | |
| src/content/journal.ts, `journalIndex` | Site, Journal | |
| src/content/campaign.ts (campaigns, gifting, atelier) | Site, Home pages | |
| src/content/collections.ts | Site, Collections | |
| src/content/size-charts.ts | Catalogue, Size guide | the size guide page draws its tables from the live charts already (`sizeChart` blocks) |

**Fixed in code**: `storageKeys`, `locale`, `currency`, `timeZone`, `orderPrefix`, `returnPrefix`;
the reasons are under "Store settings, live everywhere" above. Every other value is live.

## What later assignments take over

- **Store settings everywhere**: done (the section above). The home page's gifting line
  (`[side]/page.tsx`, `giftLine`) takes the first sentence of the live announcement; the home pages
  assignment moves it to the home bands document. The sides assignment uses `storeWording`,
  `{{sidesPhrase}}` and `{{clothingPhrase}}` as they are.
- **Written pages and journal**: done (the section above). For the single-side shop (spec/SIDES.md),
  the pages and stories already follow `settings.sides` (conditions, one-side wording, reading
  times), and `readEditorialPathsWithSides()` gives each story's side; the sides assignment adds the
  rest: a closed side's stories left off the journal and the home band and their addresses answered
  with the closed-side page (§11, §18), the category as every kicker (§11.1), the journal grid
  and Shop the story by count (§11), "Last updated" on the privacy and cookie pages as the later of
  the page's date and the date the sides last changed, and Credits listing only the photographs
  shown (§12.4).
- **Home pages and collections**: `getDocument('home.women' | 'home.men' | 'home.bands' | 'collections')`.
- **Catalogue lists, sides, appearance, newsletter**: categories (`categories.hidden`), fabrics, size
  charts (`getSizeCharts()` for the drawer too), `settings.sides`, `settings.appearance`
  (`contrastFailures` in src/lib/site/contrast.ts is the check tests/unit/theme.test.ts uses; the
  engine does not run it yet, so the appearance assignment adds the refusal to `saveDocument` and
  `restoreDocument` for `settings.appearance` before anything reads the colours; `houseFace` is
  already limited to HOUSE_FACES), the subscribers list. A table of yours that holds library photographs (a fabric's swatch) must be
  added to `photographUsage()` (src/server/admin/site/usage.ts), so the library says where each is
  used and refuses to remove one in use; a fabric or category added or removed calls
  `expireSiteContent([...], ['editorial' | 'collections'])` so the proxy answers it at once.

## Tests

| File | What it proves |
|---|---|
| `tests/unit/site-cfound.test.ts` | Every schema accepts the starting content; the starting content stored with token facts, resolved with the starting settings, deep-equals today's pages, stories, journal page, home pages, bands, collection words and settings; facts cover every value of src/content/facts.ts (`facts` and `standIn`) and follow the settings; withFacts and the unknown-fact checks; the copy checks (problems and notes) and that the starting pages and stories pass them; the contrast check; versions in words; the photograph resolver; the editors' helpers |
| `tests/integration/site-cfound.test.ts` | The engine per role against a real database: the announcement's action as each role, conflicts (documents and pages), drafts, publish, discard, restore, audit entries, cache tags expired, the proxy's lists (pages and stories opened and closed at once), removal refused while linked or offered, the checks before saving, a stored value that fails falling back, the photographs library (upload, search, in use not removable), `loadStartingContent` (empty tables, only what is missing, never over a change, reset) and `scripts/setup-db.ts` against a database that already has products |
| `tests/e2e/site-cfound.spec.ts` | On a production build, at 1440 and 390 px: the announcement changed in the office and seen on the shop at once, turned off and on, restored; two editors and the conflict refusal; a photograph uploaded, picked and removed; the grouped navigation per role (an assistant reads but cannot change; a manager has no settings or staff); a staff-only preview of a draft |
| `tests/unit/site-csettings.test.ts` | The pure functions with settings passed in: express where the prefixes say at the fee set, the cut-off hour, zones and days; EMI from the smallest order over the months and rate set; the UPI, cash-on-delivery and EMI limits; the GST state from the GSTIN (CGST + SGST or IGST, the seller kept with an order); refund dates by the window set; the product page's delivery, returns and cash-on-delivery words; the store's name, company and courier in metadata and structured data; the description and default title per open side; the side facts; the settings forms both ways (rupees, rates, months, lists) for every screen, problems under list fields; which facts follow a setting |
| `tests/integration/site-csettings.test.ts` | Every settings screen saved per role (owners; managers and assistants refused) and the menus (managers and owners); problems under their fields with nothing saved; rupees as typed; every menu link checked, an unknown fact refused; the conflict refusal naming who saved; restore as a new version; the audit entry and `site:settings` expired; Pages that state this; checkout and order placement following a changed cash-on-delivery, UPI and EMI limit and the EMI months, the express fee and the gift note's length; a new GSTIN for new orders only, each order keeping its seller and return window (and an order placed before they were kept, the starting content's); a gift note kept with the bag held to the length set now; messages with the store's name and courier now |
| `tests/e2e/site-csettings.spec.ts` | On a production build, at 1440 and 390 px: the cash-on-delivery limit raised and checkout offering it (then back, with the reason); client services' telephone changed and followed by the footer, the contact page and the WhatsApp links; a link added to the Women menu by a manager, in the static shell's navigation placeholder, the header and the phone menu at once; the express fee changed and followed by the product page's delivery check and words and checkout's order summary; the store's name and wordmark changed and followed by the browser tab, the header (static shell) and the footer; a manager reads the settings but cannot change them; everything restored afterwards |
| `tests/unit/site-cpages.test.ts` | The shop's state (`scopeOf`, `shownIn`, `oneSide`, `shownWhenLine`, `normaliseShownWhen`); the starting content read as stored with both sides open, and the size guide's parts per side; a gallery left with one photograph; the side notes (headings left empty, photographs paired badly, words that pair the sides); the section editor's helpers (every kind fresh and refused until filled in, heading addresses, names and excerpts, plain storage of points and rows, table columns, products); Read next |
| `tests/integration/site-cpages.test.ts` | Pages and stories through the actions per role: a page added and published at once (facts filled in, the proxy's list, the office list), a second at the same address refused, a draft kept off the shop, the conflict refusal, restore as the draft, discard, removal and taking off refused while linked (saying where), then allowed; fixed pages never removed or unpublished; problems by section (a condition with nothing ticked, an amount in a heading, a missing page, an unknown fact); the shop's reads in each state (Women only, Men only: one-side words, parts left out, reading times); every starting page with its facts filled in; a story added as a draft, published, its side in the proxy's list, taken off and removed; the journal page's draft; the starting content's side settings |
| `tests/e2e/site-cpages.spec.ts` | On a production build, at 1440 and 390 px: a help page added and published (200 at once), linked from the footer through Menus and footer, refused while linked, unlinked, taken off (404 at once) and removed; a journal story with an uploaded photograph and a product, previewed as a draft, published onto the journal and its page, taken off and removed; the returns page given a fact from the facts menu and the live value seen on the shop, then restored; an assistant reads the pages and stories but cannot change them |

A spec that changes site content puts it back afterwards, through the office (so the shop's cache
follows) or by clearing the draft it set.
