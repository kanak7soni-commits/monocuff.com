# Shared UI components: the contract

Every page is built from these. Each component lives in `src/ui/<Name>/` with `index.ts(x)` and a co-located `<Name>.module.css`, styled only with the role variables from `src/theme/tokens.css`. Server Components unless marked **client**. Import as `import { Button } from '@/ui/Button'`.

Visual reference: `design/boards/Components.dc.html` (and `Details.dc.html`) plus the page boards. Behaviour reference: `design/DESIGN.md` §7–§11.

## Primitives (wave 1)

| Component | Props (TypeScript) | Notes |
|---|---|---|
| `Selvedge` | `{ inverse?: boolean; className?: string }` | 5 px edge: 1 px ink, 2 px calico, 1 px madder, 1 px calico. Inverse variant on night grounds. |
| `Button` | `{ variant?: 'primary' \| 'secondary' \| 'text' \| 'inverse'; size?: 'md' \| 'lg'; href?: string; type?: 'button' \| 'submit'; loading?: boolean; loadingLabel?: string; fullWidth?: boolean; icon?: ReactNode; disabled?: boolean; onClick?; children; …aria }` | Renders `<Link>` when `href` is given, else `<button>`. Primary: ink fill, 52 px (lg 56 px). Secondary: thread outline, 48 px. Text: underlined. Loading keeps the width and shows the loading label for screen readers. |
| `Price` | `{ amount: Paise; was?: Paise \| null; size?: 'sm' \| 'md' \| 'lg'; className? }` | Always the shop font with `.price`. Sale: "₹47,950" then "was ₹68,500" struck in muted, with a visually hidden "Sale price". |
| `WovenLabel` | `{ children: string; size?: 'sm' \| 'md' }` | Manila twill, folded ends, 11 px caps (10 px on `sm`). |
| `Icon` | `{ name: IconName; size?: number; className?; title? }` | 20 px grid, 1.3–1.4 px strokes, square ends. Names: search, account, heart, heart-filled, bag, close, chevron-down, chevron-right, chevron-left, arrow-right, check, check-circle, lock, menu, plus, minus, truck, return, ruler, scissors, whatsapp, phone, map-pin, info, alert, filter, qr, card, bank, upi, clock, gift. Decorative by default (`aria-hidden`); with `title` it is announced. |
| `Field` | `{ id; label: ReactNode; hint?: ReactNode; error?: string; optional?: boolean; children: (props: { id; 'aria-describedby'; 'aria-invalid' }) => ReactNode }` | Label above, hint below, error with alert icon in madder and `role="alert"`. "(optional)" in muted after the label. |
| `TextInput` **client-safe** | native `<input>` props + `prefix?: string` (e.g. "+91") | 48 px, thread border, calico fill, madder border when `aria-invalid`. |
| `Select` | native `<select>` props | Custom chevron, same metrics as TextInput. |
| `Textarea` | native props + `maxLength` counter ("32 of 200 characters") | |
| `Checkbox` | `{ label: ReactNode; hint?; …input props }` | 20 px box, ink tick. |
| `RadioCard` | `{ name; value; checked; onChange; title: ReactNode; description?: ReactNode; aside?: ReactNode; disabled?: boolean; disabledReason?: string }` | Rows used for delivery and payment choices; the chosen card gets a 3 px ink bar on its leading edge. Group them in `RadioCardGroup { legend; children }` (a fieldset with hairline separators). |
| `Switch` **client** | `{ checked; onChange; label }` | role="switch". |
| `QuantityStepper` **client** | `{ value; min?; max; onChange; label: string; disabled? }` | − value + with 44 px targets, value in `.num`, announces changes. |
| `Accordion` | `{ items: { id; title: string; content: ReactNode; defaultOpen?: boolean }[] }` | Built on `<details>`/`<summary>` so it works without JavaScript; hairline rows, plus/minus marker. |
| `Breadcrumbs` | `{ items: { label: string; href?: string }[] }` | "Women / Coats & jackets"; last item `aria-current="page"`. |
| `Drawer` **client** | `{ open; onClose; title: string; side?: 'right' \| 'bottom'; width?: number; children; footer?: ReactNode; labelledBy? }` | Modal dialog (`<dialog>` with `showModal`), focus trap, Esc and scrim click close, scroll lock, selvedge on the leading edge, the thread animation on open (respects reduced motion). Bottom sheet on phones when `side="bottom"`. |
| `Toast` **client** | `useToast()` → `toast({ message, action?, duration? })`, or the plain `toast()` / `dismissToast()`; `<ToastRegion />` once in the layout; `ToastCard` to show one in place | Polite live region in a labelled section, bottom centre, 6 s (as on the Components board). Behind an open drawer it is visible but not clickable, so drawers confirm inside themselves. |
| `CareSymbol` | `{ symbol: CareInstruction['symbol']; label: string }` | Drawn ISO 3758 symbol plus the visible label. |
| `ChalkUnderline` | `{ children: ReactNode }` | Hand-drawn tapered stroke under a word, chalk blue; editorial use only. |
| `TapeMeasure` | `{ shown: number; total: number; label: string }` | Progress for "Showing 6 of 18 items": a tape scale with ticks every 10 % and a filled length. |
| `SwingTag` | `{ children }` | Manila tag with clipped corners and punched hole; for sale prices and gift cards. |
| `PatternPaper` | `{ children?; className? }` | Dot-and-cross background for illustrations only. |
| `Skeleton` | `{ width?; height?; lines? }` | Quiet chambray-deep blocks, no shimmer when reduced motion. |
| `Notice` | `{ tone: 'info' \| 'success' \| 'error'; title?: string; children }` | Hairline panel with an icon; success in loden, error in madder. |
| `JsonLd` | `{ data: JsonLdDocument \| JsonLdDocument[] }` | Renders `<script type="application/ld+json">` with `<`, `>`, `&`, U+2028 and U+2029 escaped. Builders in `src/lib/structured-data.ts`. Product JSON-LD needs live stock, so render it inside the Suspense boundary that reads stock. |
| `NotFoundBody` | none | The 404 body from the NotFound board: pattern piece on pattern paper, search, four links. |

Additions beyond the first contract: icons `parcel`, `calendar`, `needle`, `share`, `star`, `expand`, `mobile`; `WovenLabel tone="sale"`; a plain `Radio`; `hint` and `error` on `RadioCardGroup`; `titleIcon` and `closeLabel` on `Drawer`; `priceParts` from `Price`.

## Commerce and shell components (wave 2)

| Component | Props | Notes |
|---|---|---|
| `ProductCard` | `{ product: ProductCardData; variant?: 'full' \| 'compact'; inWishlist?: boolean; stockLine?: string; priority?: boolean; sizes?: string }` | 2:3 image (hover swaps to `hoverImage` on pointer devices), one woven label top-left, wishlist heart top-right (44 px, `aria-pressed`, label "Add the Ink Coat to your wishlist"/"Remove … from your wishlist"), name (house serif) + fabric line (italic), price left and colour chips + "3 colours" right, optional stock line in madder. Full 21/16 px, compact 17/14 px. |
| `WishlistButton` **client** | `{ productId; productName; initiallySaved: boolean; variant?: 'icon' \| 'button' }` | Calls `toggleWishlistAction`, optimistic, toast on change. |
| `ProductGrid` | `{ children; columns?: { phone: 2; tablet: 3; desktop: 3 \| 4 } }` | 24 px column gap, 40 px row gap (phone 12/28). |
| `ColourPicker` **client** | `{ colours; value; onChange }` | Named swatches with "Colour: Ink" legend; fieldset/legend; pressed state. |
| `SizePicker` **client** | `{ sizes: { size; variantId; stock }[]; system: SizeSystem; value; onChange; error?: string; guideHref? }` | Buttons in a fieldset; "Only 2 left" under low sizes; sold out dashed and struck with "Sold out"; conversion line under the row ("S is UK 8 and EU 36."). |
| `PinCheck` **client** | `{ initialPin?: string }` | "Delivering to 400050, Mumbai" with Change; calls `checkPinAction`; shows arrival dates and express availability. |
| `OrderSummary` | `{ heading?: string; lines: SummaryLine[]; totals: Totals; deliveryLabel?: string; giftWrap?: boolean; editable?: boolean; footer?: ReactNode }` | The docket: item rows (64×96 image, name, fabric, "Ink, size S (UK 8)", "Qty 1", price), perforation, Subtotal / Delivery / Gift wrap, Total with "Includes GST of ₹…" and the EMI line. Calico surface, no shadow, no order number. |
| `BagLine` **client** | `{ line: CartLineView; onChange(cart) }` | Image, name, fabric, colour and size, QuantityStepper, Move to wishlist and Remove buttons, line price. |
| `TrackingTimeline` | `{ events: TrackingEvent[]; current: string }` | Vertical steps, times in `.num`. |
| `SiteHeader` | none (reads store config; bag count and account state stream in Suspense) | Announcement, Women/Men switch, wordmark, Search button, Account (or Sign in), Wishlist, Bag (n); nav row with `aria-current`; phone header below 1080 px with Menu, search icon and Bag (n). |
| `SiteFooter` / `CheckoutFooter` / `CheckoutHeader` | none | As on the boards. |
| `SearchDialog` **client**, `MobileMenu` **client**, `MegaMenu` **client**, `BagDrawer` **client**, `SignInDrawer` **client** | | See the boards Search, MMenu, MegaMenu, Bag, SignIn. |
