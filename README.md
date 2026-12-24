# Stitchford storefront

Stitchford, an online shop for men’s shirts in India (prices in ₹, GST included), built from the Tenter storefront on the Selvedge design system. [design/STITCHFORD.md](design/STITCHFORD.md) records every decision of that change.

- **Design:** [design/](design/README.md) holds the design system (`DESIGN.md`) and the 29 approved boards.
- **Code:** Next.js 16, React 19, TypeScript, PostgreSQL 16 with Drizzle ORM, CSS Modules. Project rules are in [CLAUDE.md](CLAUDE.md).

## See the site on your computer

You need **Node.js 22** (22.9 or later) and **PostgreSQL 16**.

1. Get the code and install packages:

   ```bash
   git clone <this repository's address, from the Code button on GitHub> stitchford
   cd stitchford
   npm install
   ```

2. Create the database (run in a terminal where `psql` works as an administrator, for example `sudo -u postgres psql` on Linux or `psql postgres` on a Mac with Homebrew):

   ```sql
   CREATE ROLE tenter LOGIN PASSWORD 'tenter';
   CREATE DATABASE tenter OWNER tenter;
   ```

3. Copy the settings file and set a secret:

   ```bash
   cp .env.example .env.local
   # then edit .env.local and replace SESSION_SECRET with a long random string,
   # for example the output of: openssl rand -base64 48
   ```

4. Create the tables and load the sample catalogue and two sample customers:

   ```bash
   npm run db:migrate
   npm run db:seed
   ```

5. Start the site and open <http://localhost:3000>:

   ```bash
   npm run dev
   ```

   For the speed of the real site, use a production build instead: `npm run build` then `npm start`.

### Trying it out

- **Shop:** add something to the bag and check out. Payments use the built-in **test gateway**, so no money moves:
  - **UPI:** the payment page has a "Test payment" panel with Approve and Decline.
  - **Card:** `4111 1111 1111 1111` succeeds, `4000 0000 0000 0002` is declined; any future expiry and any CVV; the one-time password is `123456`.
  - **Cash on delivery:** confirms at once, on orders up to ₹3,000, for a fee of ₹49 (Settings, Policies).
- **Sign in** as the sample customer Ananya Rao with mobile **98200 41873**. No SMS is sent: messages are stored in the `outbox` table (the office lists them under Messages, with sign-in codes hidden), so read the code (or the one sent to an email address) with:

  ```bash
  psql postgres://tenter:tenter@127.0.0.1:5432/tenter -c "select body from outbox order by created_at desc limit 1"
  ```

  Her account has past orders, a parcel in transit (SF-0396), a return and GST invoices.
- **Phone layout:** open your browser's developer tools and switch to a phone-sized view, or open `http://<your computer's local IP>:3000` on a phone on the same Wi-Fi.
- **Components:** <http://localhost:3000/styleguide> shows every component (development only).

## Admin panel

The staff office ("Stitchford office") is at <http://localhost:3000/admin>. Staff accounts are separate from customer accounts: their own sign-in page, cookie and sessions, so a customer who is signed in to the shop is never signed in to the office.

- **Try it:** after `npm run db:seed`, sign in with **priya@stitchford.com** (owner), **arjun@stitchford.com** (manager) or **neha@stitchford.com** (assistant), password **stitchford-office-2026**. These three accounts are added only by `npm run db:seed` on your own computer, never on a hosted site (their password is public); on a host the first owner comes from `ADMIN_EMAIL` (see "Putting it online").
- **What you can change, and where.** Everything below is changed in the office and appears on the shop without a deployment. **Find a setting**, in the header of every office page, leads from a word such as "logo" or "return days" to the right field.

  | To change | Open |
  |---|---|
  | The home page: photograph, headline, sections and their order | Site, Home page |
  | The announcement above the header, also for certain days only | Site, Announcement |
  | Menus, the footer and social media links | Site, Menus and footer |
  | Collections: introduction, picture, filters, order of the products, products picked by hand | Site, Collections |
  | Help, legal, About and campaign pages; journal stories | Site, Pages; Site, Journal |
  | Page not found, the empty bag, the error page, the order confirmation, Track an order | Site, Standard wording |
  | Photographs used across the site | Site, Photographs |
  | Products, prices, sales with dates, photographs, sizes | Catalogue, Products |
  | Stock | Catalogue, Stock |
  | Categories: names, order, shown or hidden. **T-shirts are ready and hidden: press Show beside T-shirts when you sell them** | Catalogue, Categories |
  | Fabrics, size charts, customer reviews | Catalogue, Fabrics, Size guide, Reviews |
  | Discount codes and offers | Shop, Discounts |
  | The words of every email and SMS, and which are sent | Shop, Messages, Wording |
  | Store name, logo, icon, what search engines and shared links show | Settings, Store details |
  | Telephone, WhatsApp, email, company details, GST invoices | Settings, Contact and legal |
  | Colours and heading font | Settings, Appearance |
  | Payment methods, cash on delivery, delivery fees, returns and exchanges, order limits | Settings, Policies |
  | Working days and holidays, delivery times and areas, PIN codes, couriers | Settings, Delivery |
  | Open the shop, stop taking orders, or close it, now or from a set time | Settings, Shop status |
  | Staff accounts, and who changed what | Settings, Staff; Settings, History |

  What stays fixed in code, and why, is listed in `src/server/site/README.md`.
- **Roles:** everyone can see orders, returns, products, stock, customers and messages, pack and send orders, receive returns and adjust stock, and read every Site and Settings screen, Categories, Fabrics and Size guide. Managers and owners can also see the shop's takings (the figures on Overview, Sales figures, and what each customer spent), cancel orders, issue refunds, edit products and prices, and publish them; edit the site (home pages, collections, pages, journal, menus and footer, the announcement, photographs) and the catalogue's categories, fabrics and size charts; see, export and remove newsletter subscribers; and open or close the shop, change the money rules (Settings, Policies: the delivery and cash on delivery fees, free delivery, express, the payment limits and the return window) and how orders are delivered (Settings, Delivery: holidays, delivery times, PIN codes and couriers). Only owners manage staff accounts and change the store's other settings (store details, contact and legal, appearance). `src/server/admin/permissions.ts` is the table.
- **Create an account** (the first owner on a new site, or anyone from the command line):

  ```bash
  npm run admin:create -- --email priya@example.in --name "Priya Nair" --role owner
  ```

  In a terminal it asks for the password twice without showing it. Leave it blank for a temporary password, printed once; the staff member chooses their own the first time they sign in. On a server, set `DATABASE_URL` in its environment (the `npm run db:…` and `admin:create` scripts read `.env.local` only when it exists).
- **Forgotten password:** an owner resets it from Staff; if no owner can sign in, `npm run admin:create -- --email … --reset-password` gives the account a new password and signs it out everywhere.
- **Security:** passwords are hashed with scrypt; sign-in is limited to five wrong passwords per email address and network (a hundred per email address from everywhere, twenty attempts per network) in fifteen minutes, after which the address is locked there for fifteen minutes; a session lasts twelve hours from the last page opened, and seven days at most. The office is kept out of search engines.
- **Photographs** uploaded in Products are saved as 2,000 px wide JPEGs. On Vercel they go to the project's Blob store ("Putting it online", step 2); until one is connected, nothing can be uploaded there, and the office says so. Elsewhere they are saved under `public/uploads` (set `UPLOAD_DIR` to keep them elsewhere; they are left out of git), which suits one server with a lasting disk; `src/server/storage/index.ts` explains other object storage.
- **For developers:** `src/server/admin/README.md` explains roles, sessions, the audit log, stock movements and the pattern for office pages and actions; the components are in `src/ui/README.md` and at <http://localhost:3000/styleguide/admin>.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server on port 3000 |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm test` | Unit tests |
| `npm run test:integration` | Database tests (uses a `tenter_test` database owned by `tenter`) |
| `npm run test:e2e` | Browser tests with Playwright on a production build |
| `npm run db:migrate` / `npm run db:seed` | Create tables / reset the sample data |
| `npm run db:setup` | Apply migrations, load the sample data into a brand-new database only, add any missing starting content, and bring what nobody has changed in the office to this version's words (what a Vercel build runs first; it never deletes anything) |
| `npm run admin:create -- --email … --name … --role …` | Create a staff account for the office (`--reset-password` for an existing one) |

## Reskin for another store

The shop is built to be reused: another store changes its theme and its content, and no component or page. The Reskin board (`design/boards/Reskin.dc.html`, DESIGN.md §15) shows the same pages as a pottery, a skincare maker and a coffee roaster.

**Before the first deployment, or afterwards in the office.** The files below are the store's *starting content*: the settings, menus, pages, journal, home pages and size charts a fresh database is loaded with (`npm run db:seed` resets them on your own computer; every deployment's `scripts/setup-db.ts` loads what the database is missing and brings the parts nobody has saved in the office to what the files say now, so nothing changed in the office is ever overwritten), and the fallback for any value that is missing or fails its checks. Edit them to reskin a store before its first deployment; once it is live, change the site from the office (Site and Settings at /admin). A correction made here still reaches a live shop with its next deployment wherever the office has not changed that part. `src/server/site/README.md` says where each value lives and what stays fixed in code.

1. **Colours and type: `src/theme/tokens.css`.** Swap the named colours (the dye book, including the inverse set used on the footer and the dark bands) and keep the roles; components only use roles such as `--ink`, `--surface` and `--hairline`. Stitchford's are its own palette's (oxford, poplin, sky, ink, graphite, pencil, madras green, bengal red, sprig, marker paper and the dark-ground set; design/brand/palette.json), and the office's Settings, Appearance lists the names in `NAMED_COLOURS` (`src/lib/site/settings.ts`), so rename both together. Map a role to another named colour where the new store needs it: for a pottery whose edge is a celadon glaze line, add `--c-celadon` and set `--thread: var(--c-celadon)`, and put iron red in the alert slot, so it is `--negative`, `--sale` and `--thread-text` (the thread's colour wherever it is text or a small mark: link hovers, "Only 2 left" and its corner; celadon and amber are too light for text, while Stitchford's madras green is dark enough to be its own). Scrims and shadows follow `--c-ink`. The type scale, its weights (`--fw-*`) and tracking are here too. Check the colour pairs again (DESIGN.md §4.3); a test checks every text role against the ground and the surface.
2. **Facts: `src/theme/store.ts`.** The name (one constant, so "About Stitchford" follows it), the wordmark, the description for search engines, `themeColor` (the page ground, for the phone's browser bar; a test checks it matches `--c-oxford`), the legal name, registered office and GSTIN (its first two digits give the seller's state for GST), customer care (the telephone once, so the call and WhatsApp links follow it; the key stays `clientServices`), the Grievance Officer, order and return number prefixes (`SF-0419`, `RT-0120`, invoices `SF/2026-27/0419`), the cookie and browser-storage names, the UPI ID for payments, policies and limits, delivery, the announcement, navigation, the phone menu's links, the popular searches and the footer.
3. **The house typeface: Settings, Appearance.** Albert Sans (Stitchford's) and the four faces of the Reskin board (Baskervville, Brygada 1918, Bona Nova and Castoro) are already loaded; choose one in the office (the starting choice is `STARTING_HOUSE_FACE` in `src/theme/faces.ts`). next/font has to name each face in code, so offering a different face means editing `src/theme/fonts.ts`, `faces.ts` and `house-faces.ts` together; every amount stays in the interface face, whichever is chosen. The interface face stays.
4. **Wordmark, icons and share image: `src/theme/logo.ts` and `design/brand`.** The wordmark is a drawing (`WORDMARK` in `src/theme/logo.ts`, drawn by `src/ui/Wordmark` in the text colour around it); it shows while the wordmark in Settings, Store details is the word it spells, and a wordmark staff type instead is set as text (spaced by `--tracking-wordmark`). Set `path` to null for a store whose wordmark is text. The favicon, `icon.svg`, the Apple icon, the web app manifest's icons and the 1200 × 630 share image are rendered from `design/brand/logo-mark.svg` and `design/brand/share.svg` by `node scripts/brand/icons.mjs`. Once the shop is live, its owner replaces the logo, the icon and the picture for shared links in Settings, Store details, without a deployment.
5. **Words: `src/content`.** The help, legal, About and journal pages, the fabrics and the size charts (with stand-in policies in `facts.ts`), the home page's headline, photographs and bands (`campaign.ts`), the collection introductions, "Shop the look" rows and empty-collection words (`collections.ts`), and every email and SMS (`messages.ts`).
6. **Catalogue and photographs.** The products and sample customers (`src/server/data/catalogue.ts`, `scripts/seed.ts`), photographs in `public/images` (described in `src/data/images.json`) and textures in `public/textures`. The shirts' stand-in images (studio flat-lays of each colourway from the front, the back, the collar and the cuff, each product's technical drawing and the fabric swatches) are generated from `scripts/shirtgen/catalogue.json` by `node scripts/shirtgen/shirtgen.mjs` and copied into `public/images` by `node scripts/shirtgen/publish.mjs`; `scripts/shirtgen/README.md` explains both. DESIGN.md §16 lists every stand-in to replace.

Then run `npm test`: `tests/unit/theme.test.ts` fails if a colour, the store's name, an order-number prefix, a contact, a legal detail or a typeface's name is written anywhere in the code outside these places, or if text is set in the edge colour, and the copy tests check the words. The end-to-end tests assert the store's own copy and sample data, so update them with the content.

This was tried with the Reskin board's pottery, Fettle: its palette (slip `#E9E6E0` for the ground, bisque `#F6F4F0` for surfaces, tenmoku `#2B211C` for ink, muted `#5E5249`, line `#857A70`, kraft `#D9C9AC` for tags, iron red `#8A3A1E` in the alert slot, celadon `#5F7F6E` for the edge), the lower-case wordmark "fettle" and the order prefix FT, changed in `tokens.css` and `store.ts` alone, gave the home and product pages in Fettle's colours and name with nothing else edited: the celadon glaze line along every edge, "Only 2 left" and its corner in iron red.

## Putting it online

### On Vercel

A shop that takes orders needs Vercel's Pro plan: the free Hobby plan is for personal or non-commercial use only ([Vercel's terms](https://vercel.com/legal/terms), section 4). Hobby is enough to prepare the shop and try it.

1. **Import the repository** in Vercel (Add New, Project). Keep the detected framework (Next.js) and the default build settings: Vercel runs `npm run vercel-build`, which prepares the database and then builds. The first deployment, which importing starts, stops with a message, because the project has no database or settings yet. That is expected: go on with steps 2 and 3, then deploy again.
2. **Add a database, and storage for photographs.** In the project, open Storage:
   - Choose Neon (Postgres), set its region to Singapore, and connect it to the project for every environment. Singapore is the nearest to India that Neon offers, and [the region cannot be changed later](https://neon.com/docs/introduction/regions). Connecting it sets `DATABASE_URL` (and a direct address for migrations). Supabase or another Postgres works too: set `DATABASE_URL`, or `POSTGRES_URL`, yourself.
   - Then have the shop run beside its database: open Settings, Functions, **Function Regions**, and choose Singapore (`sin1`), or the region nearest to a database elsewhere. [Vercel runs a new project in Washington, D.C.](https://vercel.com/docs/functions/configuring-functions/region) until told otherwise. A page asks the database several things one after another, so with half the world between them every page takes seconds longer.
   - Choose **Create Storage**, then **Blob**, and set its access to **Public**, since photographs in a private store cannot be shown; [the choice cannot be changed later](https://vercel.com/docs/vercel-blob). Connecting the store sets `BLOB_STORE_ID`, which is all the shop needs (it also works with a read-write token, `BLOB_READ_WRITE_TOKEN`). Until a store is connected, nothing can be uploaded in the office; when you connect one later, redeploy.
3. **Add the settings** under Settings, Environment Variables:
   - `SESSION_SECRET`: a random string of at least 32 characters, for example the output of `openssl rand -base64 48`. Required. Keep it the same from one deployment to the next: with another one the unsubscribe links in emails already sent stop working, and the buttons of a page opened before the deployment ask for the page to be reloaded.
   - `CRON_SECRET`: another random string of at least 32 characters. Vercel sends it with the scheduled job in `vercel.json` that releases unpaid orders and their stock, and deletes personal data when the privacy policy says.
   - `SITE_URL`: only once you use your own domain (step 5); until then the project's `.vercel.app` address is used.
   - `SEED_SAMPLE_DATA=false` if the shop should start with an empty catalogue instead of the sample data: add it before the first deployment that has a database. Sample data is only ever loaded into a brand-new, empty database, so the variable has no effect afterwards and can be left or removed.
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD` (at least 12 characters) and `ADMIN_NAME`: the first owner of the office at `/admin`, created on the next deployment while there are no staff accounts. The password works once: you choose your own at the first sign-in. Then delete `ADMIN_PASSWORD` from the settings.
4. **Redeploy** (Deployments, the menu beside the latest one). A build checks every setting before it touches the database, and stops with a message that names what is missing or wrong. On the first deployment the build then creates the tables, loads the site's starting content and, because the database is brand new, the sample catalogue and the two sample customers (never the sample staff). Later deployments apply new migrations, add any starting content the database is missing, bring the parts nobody has changed in the office to the new version's words, and store the seller and return window with any order that has none; they never load sample data again, overwrite what staff have changed or delete anything, even while the catalogue is empty. What staff save while a deployment is being built can take up to a day to appear on the pages that deployment prepared; saving it once more afterwards shows it at once. Every deployment that uses a database prepares it in this way, previews included, so give previews a database of their own once the shop is live. The build reads the catalogue to prerender pages, so it needs the database too.
5. **Use your own domain.** In the project, open Settings, Domains, choose **Add Existing** and enter `stitchford.com`; accept the `www` address Vercel suggests with it. Vercel recommends `www.stitchford.com` as the main address, with `stitchford.com` redirecting to it (**Edit** beside `stitchford.com`, **Redirect to**). Then add the DNS records shown there (an A record for `stitchford.com` and a CNAME record for `www`) at the company the domain was bought from: the values are the project's own, so copy them from that page. The certificate for HTTPS is made automatically once the records are found. Last, set `SITE_URL` to `https://www.stitchford.com` and redeploy, so links in messages and search engines use it.

Deploy whenever you like: customers can be in the middle of an order. On the Pro plan [Skew Protection](https://vercel.com/docs/skew-protection) (Settings, Advanced; already on in a new project) keeps a page opened before the deployment on its own version, for 12 hours unless you change it. Without it, what is pressed on such a page is still done; the page is then loaded again and goes on to where it was leading (`src/ui/after-update.ts`).

On Vercel's Hobby plan a scheduled job can run once a day, so unpaid orders are released by the next checkout from the same shopper or by the daily job, and an email that could not be sent at first is tried again within a few minutes, then with the next one or by that job; on Pro, change the schedule in `vercel.json` to every five minutes (`*/5 * * * *`).

### Send emails

Order confirmations, dispatch, delivery and refund emails are written from the first day and listed in the office (Messages), but they are sent only once an email provider is connected. The shop works with [Resend](https://resend.com):

1. **Create an account** with Resend. Under **Domains**, choose **Add Domain**, enter `stitchford.com`, and add the DNS records shown on its **Records** tab at the company the domain was bought from. Resend checks them, often within 15 minutes and at most 72 hours. (It suggests a subdomain such as `mail.stitchford.com`, which works too; the sending address below then has to be on that subdomain.) It also recommends a DMARC record once the domain is verified: a TXT record named `_dmarc` with the value `v=DMARC1; p=none;`.
2. **Create an API key** under **API keys**, **Create API Key**, with the permission **Sending access**.
3. **Add three settings** in Vercel (Settings, Environment Variables):
   - `MESSAGE_PROVIDER`: `resend`
   - `RESEND_API_KEY`: the key
   - `EMAIL_FROM`: the address emails come from, such as `orders@stitchford.com`. It needs no mailbox: replies go to customer care's address (Settings, Contact and legal), which does. Left out, emails come from customer care's address.
4. **Redeploy**, open Messages in the office and press **Send a test email**: it goes to the address you are signed in with. Messages then shows, for each email, whether it was sent, is waiting or failed and why, with a button to send it again. Emails written before the provider was connected are not sent on their own; send the ones you need from the same page.

Give preview deployments no key (choose only the Production environment for these settings), so a test order never emails anyone. Resend's free plan limits the emails sent in a day and in a month; an email over the limit waits, and is given up after a day.

**SMS and WhatsApp are not connected.** India's mobile operators carry an SMS only from a business registered with them (DLT), in words they have approved, and WhatsApp only templates it has approved, so both need registrations in the business's own name. Until an SMS provider is connected, customers sign in with a code sent to their email address, and the sign-in form asks for it first; order updates go by email alone. `src/server/admin/README.md`, "Sending messages", explains how a provider is added.

### Before taking real orders

Connect a real payment provider in place of the test gateway, and email as above. Until then anyone can approve their own payment with the test controls, so the site must not take real orders on `PAYMENT_PROVIDER=test`; the sample customers' mobile numbers and email addresses are stand-ins and must not receive real messages. Replace the stand-in content listed in DESIGN.md §16.

The office keeps the list for you: **Before you open**, at the top of Overview for managers and owners, names each sample detail still in use, each service not connected and each thing to check, with a link to where it is done. An owner can hide it, and show it again in Settings.

### Other hosts

Any Node.js host with PostgreSQL works. Set the variables from `.env.example`, with a `SESSION_SECRET` of your own (the example is refused on a real address), then run:

```bash
npm ci --include=dev
npm run db:setup
npm run build
npm start
```

`db:setup` applies the migrations and loads the starting content and, into a brand-new database only, the sample data. `--include=dev` is needed because the scripts run with a development package. Then call `POST /api/cron/expire-orders` every few minutes with the `CRON_SECRET` bearer token.

The shop can be restarted at any time, and can run as several copies on one database: a change saved in the office reaches every copy within a few seconds. Several copies on different machines need Vercel Blob, or one shared folder (`UPLOAD_DIR`), for the photographs uploaded in the office.

The limits on sign-in codes, passwords, order tracking, Notify me, the newsletter and search also count by network address, taken from `X-Real-IP` (else the first `X-Forwarded-For` address): the host in front of the shop must set that header itself, replacing whatever the browser sent (Vercel does).
