# Stitchford storefront

A men's shirt shop for India (prices in ₹, GST included), made from the Tenter storefront and built on the Selvedge design system. The design is in `design/`: `STITCHFORD.md` is the build spec (every Stitchford decision; it wins where the others differ), `DESIGN.md` is the system (tokens, components, copy rules), `design/brand/` is the brand, and `design/boards/*.dc.html` are the 29 approved Tenter screens (open them as HTML to see exact layouts; DESIGN.md says where Stitchford departs from them). The build must match the boards as STITCHFORD.md and DESIGN.md amend them; where it improves on them, the improvement must stay within DESIGN.md.

@AGENTS.md

## Stack and commands

- Next.js 16.5 (App Router, Turbopack, **Cache Components on**), React 19.3, TypeScript 5.9 strict, PostgreSQL 16 with Drizzle ORM, Zod, CSS Modules. No Tailwind, no UI kits, no CSS-in-JS.
- Local database: `postgres://tenter:tenter@127.0.0.1:5432/tenter` (tests use `tenter_test`). If Postgres is not running: `su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/postgresql/tenter-data -l /var/lib/postgresql/tenter.log -o '-p 5432 -k /tmp' start"`.
- `npm run dev` · `npm run build` · `npm run typecheck` · `npm run lint` · `npm test` (unit) · `npm run test:integration` (database flows) · `npm run test:e2e` (Playwright, Chromium pre-installed at `/opt/pw-browsers`; Playwright is pinned to 1.63.0 to match it).
- `npm run db:migrate` · `npm run db:seed` (resets and loads the stand-in catalogue and two customers) · `npm run db:generate` after editing `src/server/db/schema.ts`.

## Architecture

- `src/theme/tokens.css`: the only place colours, type sizes, spacing and motion are defined. Components use the role variables (`--ink`, `--surface`, `--hairline`…), never hex values. `src/theme/store.ts`: store name, legal details, policies, navigation, footer. These two files (with `src/content/*`) are the store's *starting content*: what a new database is loaded with, and the fallback for a missing or invalid value. Reskinning a store before its first deployment means editing them; once it is live, the owner changes the site in the office (/admin). A deployment brings the parts nobody has saved in the office to what these files say now (`src/server/site/follow.ts`) and never touches the rest. `src/server/site/README.md` says where each value lives and what stays fixed in code.
- `src/lib/*`: pure functions with unit tests: `money` (paise; `formatINR`), `gst`, `pricing` (`totals`, the single source of every total), `delivery`, `dates` (IST, "Thursday 29 October"), `sizes`, `states`, `images` (`staticImage(src)` for editorial photos).
- `src/server/*`: server-only data access (`import 'server-only'`). Never import these from a Client Component. `catalog` (cached reads), `cart`, `wishlist`, `session`, `auth` (mobile one-time code), `orders` (place, pay, expire, read), `returns`, `messages` (outbox), `pincode`, `payments/*` (provider interface and the test gateway).
- `src/app/actions/*`: the only way the browser changes data. Client Components import these Server Actions; they return typed results (`{ ok: true, … } | { ok: false, message }`) and call `refresh()` so server-rendered counts update.
- `src/ui/*`: shared components (one folder per component with its `.module.css`). `src/app/*`: routes. The shop's Client Components load no Zod and no settings schema (once a fifth of what a page downloads): what they share with a schema has a module of its own, such as `src/lib/site/link-kind.ts` (`tests/unit/shop-scripts.test.ts`).

## Next.js 16 rules (read `node_modules/next/dist/docs/` before using any API you are unsure of)

- **Cache Components is on.** Catalogue reads in `src/server/catalog.ts` use `'use cache'` and are part of the static shell. Anything that reads the request (cookies through `getViewer`, `getCart`, `getBagCount`, `getWishlist`, `getSignedInUser`, `getStock`, `getOrderForViewer`, `searchParams`, `headers`) must be rendered **inside a `<Suspense>` boundary** with a sensible fallback (a quiet skeleton, never a spinner on the whole page). A request-time read outside Suspense fails the build.
- `params` and `searchParams` are Promises. Dynamic segments need `generateStaticParams` (products, sides, categories) or a Suspense boundary.
- Middleware is now `src/proxy.ts`. `revalidateTag(tag, 'max')` needs two arguments; use `refresh()` from `next/cache` after mutations that change request-time UI.
- Images: `next/image` with explicit `width`/`height` from the database or `staticImage()`, a correct `sizes` attribute, and `priority` only on the largest image above the fold. Allowed qualities: 60, 75, 90.

## Design and copy rules (non-negotiable)

- **Write like an established clothing company** (`design/brand/voice.md`: the standard, preferred terms, lengths, approved lines, before and after). Clear, confident, courteous, brief; the benefit first, then facts. Say what the shop offers, never what it leaves out (no "we only make", "nothing else"); no slogans, jokes, asides, chatty fillers or contractions. Words for the whole range say "item", "product" or "order"; "shirt" is for shirts, so T-shirts (hidden until the owner shows them) never make a page untrue. Fabric, never cloth. The office follows the same standard.
- Follow `design/DESIGN.md` §13 voice and glossary, as `design/STITCHFORD.md` §2.5 and §8 amend them: Bag, Wishlist, items, Fabric, Sale, Free (in price cells and in prose; never "complimentary"), Sold out + Notify me, "Only 2 left in M", Order SF-0419, Order summary, Complete the look, You may also like, Shop by category, Sign in. No middot strings ("A · B"), no developer or interface-describing words in customer copy ("selected", "toggle", "click here", "placeholder"), no [BRACKETS], no exclamation marks. British-Indian spelling. Dates as "Thursday 29 October", times as "10 am".
- Money: always `formatINR(paise)` (₹68,500, ₹1,48,000) inside an element with class `price` or in the shop font. Never put an amount in the house face (Albert Sans): every amount stays in the shop face so prices look the same everywhere and the figure rules hold (DESIGN.md §5.2); words the owner writes go through `<Typeset text>` (src/ui/Typeset), which sets any amount in them so. Tabular figures (`.num`) only on digit-only spans. Prices shown are GST-inclusive: product pages say "Inclusive of all taxes".
- Look: square corners; shadows only on drawers, dialogs and menus; group with hairlines and spacing rather than boxes; pattern paper never behind text; one filled primary button per view; actions are `<button>`, navigation is `<a>`/`<Link>`; targets at least 44 px on touch; visible focus rings. The selvedge stripe tops every page and drawer.
- Breakpoints: phone below 768 px, tablet 768–1079 px, desktop from 1080 px (`@media (min-width: 768px)`, `@media (min-width: 1080px)`). The desktop header and nav row appear from 1080 px; below that, the phone header with the Menu button.
- Accessibility: real labels on every field, errors announced (`role="alert"` or `aria-live`), dialogs trap focus and close on Esc, `aria-pressed`/`aria-current`/`aria-expanded` where the boards show state, alt text describing the photograph, `prefers-reduced-motion` respected.

## Testing

Write or extend tests with every feature: unit tests for pure logic, integration tests (`tests/integration`, real database) for server modules, Playwright tests (`tests/e2e`) for each customer journey. Run `npm run typecheck`, `npm run lint` and the relevant tests before calling work finished.
