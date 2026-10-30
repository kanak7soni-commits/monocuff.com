# Tenter storefront

A luxury clothing shop for India (prices in ₹, GST included), built on the Selvedge design system. "Tenter" is a stand-in name.

- **Design:** [design/](design/README.md) holds the design system (`DESIGN.md`) and the 29 approved boards.
- **Code:** Next.js 16, React 19, TypeScript, PostgreSQL 16 with Drizzle ORM, CSS Modules. Project rules are in [CLAUDE.md](CLAUDE.md).

## See the site on your computer

You need **Node.js 20.9 or later** (22 recommended) and **PostgreSQL 16**.

1. Get the code and install packages:

   ```bash
   git clone https://github.com/chandanvsharma00/e-com.git
   cd e-com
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
  - **Cash on delivery:** confirms at once, on orders up to ₹50,000.
- **Sign in** as the sample customer Ananya Rao with mobile **98200 41873**. No SMS is sent: messages are stored in the `outbox` table, so read the code with:

  ```bash
  psql postgres://tenter:tenter@127.0.0.1:5432/tenter -c "select body from outbox order by created_at desc limit 1"
  ```

  Her account has past orders, a parcel in transit (TN-0396), a return and GST invoices.
- **Phone layout:** open your browser's developer tools and switch to a phone-sized view, or open `http://<your computer's local IP>:3000` on a phone on the same Wi-Fi.
- **Components:** <http://localhost:3000/styleguide> shows every component (development only).

## Admin panel

The staff office ("Atelier office") is at <http://localhost:3000/admin>. Staff accounts are separate from customer accounts: their own sign-in page, cookie and sessions, so a customer who is signed in to the shop is never signed in to the office.

- **Try it:** after `npm run db:seed`, sign in with **priya@tenter.in** (owner), **arjun@tenter.in** (manager) or **neha@tenter.in** (assistant), password **atelier-office-2026**. These three accounts are added only outside production.
- **Roles:** everyone can see orders, returns, products, stock, customers and messages, pack and send orders, receive returns and adjust stock. Managers and owners can also cancel orders, issue refunds, edit products and prices, and publish them. Only owners manage staff accounts.
- **Create an account** (the first owner on a new site, or anyone from the command line):

  ```bash
  npm run admin:create -- --email priya@example.in --name "Priya Nair" --role owner
  ```

  In a terminal it asks for the password twice without showing it. Leave it empty for a temporary password, printed once; the staff member chooses their own the first time they sign in. On a server without `.env.local`, run `DATABASE_URL=… npx tsx scripts/admin-create.ts …`.
- **Forgotten password:** an owner resets it from Staff; if no owner can sign in, `npm run admin:create -- --email … --reset-password` gives the account a new password and signs it out everywhere.
- **Security:** passwords are hashed with scrypt; sign-in is limited to five wrong passwords per email address (and twenty attempts per network address) in fifteen minutes, after which the address is locked for fifteen minutes; a session lasts twelve hours from the last page opened, and seven days at most. The office is kept out of search engines.
- **Photographs** uploaded in Products are saved as 2,000 px wide JPEGs under `public/uploads` (set `UPLOAD_DIR` to keep them elsewhere; they are not part of the code and are left out of git). On more than one server, or a host whose disk is replaced on each deploy, use object storage instead: `src/server/storage/index.ts` explains the swap.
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
| `npm run admin:create -- --email … --name … --role …` | Create a staff account for the office (`--reset-password` for an existing one) |

## Reskin for another store

The shop is built to be reused: another store changes its theme and its content, and no component or page. The Reskin board (`design/boards/Reskin.dc.html`, DESIGN.md §15) shows the same pages as a pottery, a skincare maker and a coffee roaster.

1. **Colours and type: `src/theme/tokens.css`.** Swap the named colours (the dye book, including the inverse set used on the footer and the atelier band) and keep the roles; components only use roles such as `--ink`, `--surface` and `--hairline`. Map a role to another named colour where the new store needs it: for a pottery whose edge is a celadon glaze line, add `--c-celadon` and set `--thread: var(--c-celadon)`, and put iron red in the madder slot, so it is `--negative`, `--sale` and `--thread-text` (the thread's colour wherever it is text or a small mark: link hovers, "Only 2 left" and its corner; celadon and amber are too light for text). Scrims and shadows follow `--c-indigo-deep`. The wordmark's letter spacing is `--tracking-wordmark` (`0.34em` for spaced capitals, about `0.02em` for a lower-case wordmark); smaller settings follow it. Check the colour pairs again (DESIGN.md §4.3); a test checks every text role against the ground and the surface.
2. **Facts: `src/theme/store.ts`.** The name (one constant, so "About Tenter" and the atelier's name follow it), the wordmark, the description for search engines, `themeColor` (the page ground, for the phone's browser bar; a test checks it matches `--c-chambray`), the legal name, registered office, GSTIN and seller state, client services (the telephone once, so the call and WhatsApp links follow it), the Grievance Officer, the atelier, order and return number prefixes (`TN-0419`, `RT-0120`, invoices `TN/2026-27/0419`), the cookie and browser-storage names, the UPI ID payments go to, policies and limits, delivery, the announcement, navigation, the services in the nav's panels, the phone menu's links, the popular searches and the footer.
3. **The house typeface: `src/theme/fonts.ts`.** next/font has to name the face in code, so it lives beside the tokens. Swap the display face (Brygada 1918, Bona Nova or Castoro on the Reskin board) and check that it has the rupee sign, or keep every amount in the interface face as now. The interface face stays.
4. **Words: `src/content`.** The help, legal, house and journal pages and the size charts (with stand-in policies in `facts.ts`), the home page campaigns, gifting band and atelier band (`campaign.ts`) and the collection introductions, "shop the look" rows and fittings tile (`collections.ts`).
5. **Catalogue and photographs.** The products and sample customers (`src/server/data/catalogue.ts`, `scripts/seed.ts`), photographs in `public/images` (described in `src/data/images.json`) and textures in `public/textures`. DESIGN.md §16 lists every stand-in to replace.

Then run `npm test`: `tests/unit/theme.test.ts` fails if a colour, the store's name, an order-number prefix, a contact, a legal detail or a typeface's name is written anywhere in the code outside these places, or if text is set in the edge colour, and the copy tests check the words. The end-to-end tests assert Tenter's own copy and sample data, so update them with the content.

This was tried with the Reskin board's pottery, Fettle: its palette (slip `#E9E6E0` for the ground, bisque `#F6F4F0` for surfaces, tenmoku `#2B211C` for ink, muted `#5E5249`, line `#857A70`, kraft `#D9C9AC` for tags, iron red `#8A3A1E` in the madder slot, celadon `#5F7F6E` for the edge), the lower-case wordmark "fettle" and the order prefix FT, changed in `tokens.css` and `store.ts` alone, gave the home and product pages in Fettle's colours and name with nothing else edited: the celadon glaze line along every edge, "Only 2 left" and its corner in iron red.

## Putting it online

The site needs a Node.js host and a PostgreSQL database, for example Vercel with Neon, Supabase or another managed Postgres. Set the variables from `.env.example` on the host (with `SITE_URL` set to the real address), run `npm run db:migrate` against the production database, and schedule `POST /api/cron/expire-orders` every few minutes with the `CRON_SECRET` bearer token. Before taking real orders, connect a real payment provider and SMS/email sender in place of the test gateway and the outbox. Until then anyone can approve their own payment with the test controls, so the site must not take real orders on `PAYMENT_PROVIDER=test`. The limits on sign-in codes, passwords, order tracking, Notify me, the newsletter and search also count by network address, taken from `X-Real-IP` (else the first `X-Forwarded-For` address): the host in front of the shop must set that header itself, replacing whatever the browser sent.
