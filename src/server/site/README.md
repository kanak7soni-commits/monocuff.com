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
| `getDocument(key)` | the published document, facts filled in (`getDocument('home.women')`) | `site:doc:<key>`, `site:settings` |
| `getSizeCharts()` | the size charts | `site:doc:size-charts`, `site:settings` |
| `getPage(href)`, `listPages(section?)` | `ContentPage` (the src/content shape), facts filled in | `site:pages`, `site:page:<href>`, `site:settings` |
| `getStory(slug)`, `listStories()` | `JournalStory`, newest first, reading time worked out | `site:stories`, `site:story:<slug>`, `site:settings` |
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

**Fixed in code, with the reason**: `storageKeys` (renaming a cookie signs everyone out and empties
their bags), `locale`, `currency`, `timeZone` (prices, dates and invoices assume en-IN, INR and IST
throughout), `orderPrefix`, `returnPrefix` (existing order and return numbers, invoices and the
lookups that parse them depend on them).

## What later assignments take over

- **Store settings everywhere**: replace `store.*` and `facts`/`standIn` reads across src (pricing,
  delivery, EMI, payment limits, messages, invoices, metadata) with `await getSettings()` and pass
  values into pure functions; build the Settings screens on `saveDocumentAction`. The home page's
  gifting line (`[side]/page.tsx`, `giftLine`) still takes the first sentence of the starting
  announcement; move it to the home bands document.
- **Written pages and journal**: switch the routes to `getPage`, `listPages`, `getStory`,
  `listStories` (and `generateStaticParams` from the database), the proxy already reads the stored
  lists; build the editors on pages.ts and stories.ts; the preview convention above.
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

A spec that changes site content puts it back afterwards, through the office (so the shop's cache
follows) or by clearing the draft it set.
