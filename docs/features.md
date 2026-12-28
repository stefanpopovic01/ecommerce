# Features

What the shop does today, built and tested. It has three parts:

- **The backend** (Django API): the data and every rule. Sections 1–11.
- **The shop** (Next.js): what customers see. Section 12.
- **The staff panel** (React): where the shop's staff work. Section 13.

How things are built, and why, is in `decisions.md`.

# Backend  

## 1. Product Catalog
- Product listing (name, description, images, price, SKU)
- Product variants (size, color, etc.) with their own price, sale price and SKU
- Categories & subcategories (nested, any depth)
- Collections (curated groupings in a staff-chosen order)
- Filters: category (including subcategories), collection, price range, in stock, on sale
- Search by product name
- Sorting (price, newest)
- Stock status (in stock, low stock "Još samo X", out of stock); exact stock never shown to customers
- Multiple product images per product or variant (Cloudinary, sizes built per use)
- Draft / active / archived products
- SEO-friendly URLs (slugs), meta title and description, sitemap

## 2. Cart & Checkout
- Persistent cart (tied to the account, or to a guest token)
- Guest cart merged into the account after login
- Guest checkout (no forced account creation)
- Cart quantity updates, remove items
- Real-time stock validation in the cart (sold out, not enough, no longer for sale)
- "Price changed since you added it" notice
- Shipping method selection (delivery, in-store pickup)
- Free shipping above a threshold
- PDV shown on every order (prices include PDV)
- Discount codes
- Order summary before ordering (checkout preview with all totals)
- Cash on delivery
- Protection against double orders (double click, retried request)
- Protection against price changes during checkout
- Safe under load: two customers can't buy the last item, and the last use of a code can't be taken twice
- Order confirmation email

## 3. User Accounts
- Registration / login (email + password, Google)
- Email verification
- Password reset and password change
- Profile management (name, phone)
- Saved addresses (up to 10, default shipping and billing)
- Order history and order details
- Order status
- Account deletion

## 4. Inventory & Order Management
- Stock per variant, with full history of every change (who, when, why)
- Receiving deliveries and stock corrections
- Low-stock list
- Order lifecycle: pending → confirmed → packed → shipped → delivered, plus cancelled and returned
- Separate payment status: unpaid → paid → refunded
- Order timeline (every status, payment and shipment change, with who did it)
- Internal staff notes on orders
- Editing phone, addresses and note before packing
- Cancellations (stock goes back automatically)
- Returns, with or without restocking
- Marking COD orders paid and refunded
- Fiscal receipt number on each order, and a list of orders missing one

## 5. Payments
- Cash on delivery
- Payments table ready for Stripe (card payments after launch)

## 6. Shipping & Fulfillment
- Flat shipping rates with an optional free-shipping threshold
- Delivery time estimates (working days)
- In-store pickup
- Shipments with tracking numbers and the cash amount the courier collects
- Courier-independent design: works with any courier today (tracking number typed by staff), API integrations can be added per courier

## 7. Notifications
- Order confirmation email (with a link to the order)
- Shipped email (tracking number, amount to pay the courier)
- Cancellation email

## 8. Marketing
- Discount codes: percentage, fixed amount, free shipping; minimum order, dates, total and per-customer limits
- Collections for promotions ("Letnja kolekcija")
- Sitemap and SEO metadata

## 9. Staff API
- Catalog management (products, variants, images, categories, collections)
- Stock management
- Order management, with only the actions valid for each order's state
- Shipping method management
- Discount code management, with usage per code
- Customer and staff user management (invite staff, roles, deactivate, password reset, confirmation email)
- Staff sign-in with email and password or Google, invite and reset links that open the panel
- Last login recorded for everyone
- Roles: Administrator, Katalog, Magacin, Podrška, each with exactly the permissions its job needs

## 10. Performance & Technical
- Image delivery through a CDN (Cloudinary), uploaded straight from the browser
- Fixed number of database queries per page, tested (no slowdowns as data grows)
- Interactive API documentation (development only)
- 940+ automated tests, including real parallel-request tests
- CI on every push: backend tests, lint and migrations; both frontends' lint, types and build; a check that the API types match the backend; browser tests of a guest order shipped from the panel and of each role's menu; a weekly audit of dependencies

## 11. Security
- Rate limiting on login, registration, cart, checkout and discount codes
- Login tokens with rotation and logout (blacklist)
- Guest order links that can't be guessed or forged
- Database rules that refuse impossible data (negative stock, totals that don't add up)
- Staff permissions checked on every action
- Customers can only ever see their own carts and orders
- Login in httpOnly cookies, with CSRF protection
- Production settings: HTTPS only, secure cookies, HSTS, CORS limited to the shop's own sites
- Django admin only for the developer (superusers), at a non-obvious address
- Errors reported to Sentry (or GlitchTip) when configured, with personal data filtered from logs

# Shop

## 12. Shop (what customers see)
- Home page: hero video, collections, categories, products on sale, key ingredients on a skin diagram, about, FAQ
- Product list with filters, sorting and pages, all kept in the address so a link shows the same list
- Category and collection pages, search
- Product page: photos, variant choice, price and sale price, stock status, related products
- Cart drawer that stays up to date across open tabs, with stock and price-change notices
- Checkout as a guest or logged in: saved addresses, shipping method, discount code, totals checked before ordering
- Order confirmation page, and a private link for guests to see their order
- Account: register, log in (email or Google), confirm email, forgotten and new password, profile, addresses, orders, account deletion with a confirmation email
- Delivery and payment, returns, terms of purchase and privacy pages
- SEO: page titles and descriptions, a link preview picture on every page, sitemap and robots.txt
- Real 404 and error pages, loading skeletons, works on phones and with a keyboard
- One shop's name, texts and look live in two files, so the shop can be reused for another client

# Staff panel

## 13. Staff panel (where staff work)
- Sign-in with email and password or Google, forgotten password, invite links to set a first password
- Each person sees only the sections and buttons their role allows
- Home: what needs doing today, order figures, a daily chart of orders and low stock, block by block by role
- Orders: list with tabs, search and filters; order page with only the actions valid now (confirm, pack, ship, deliver, cancel, return, paid, refunded), notes, history, editing details before packing, fiscal receipt number, packing slip to print, or all confirmed orders' slips at once
- Products: list, search and filters; new product with its variants; editing that sends only what changed; photos uploaded straight to Cloudinary, reordered and tied to variants; stock receiving, corrections and history
- Stock: one row per variant, with low-stock and sold-out tabs
- Categories as a tree with order per level; collections with their own product order
- Discount codes: list, create, edit, usage per code
- Shipping methods: add, edit, reorder, turn on and off, with a warning before turning off the last one
- Users: staff and customers, invites and their state, last login, roles, name and phone, deactivate and activate, password and confirmation emails, a customer's orders
- Warns before leaving a form with unsaved changes; works on phones

---

## Before launch
- Deployment (hosting, domain, email sending, the panel's CSP, production Google sign-in origins, deploys that wait for a green CI run)
- Replace the starter brand with the client's own

## After launch
- Card payments (Stripe)
- Courier API integrations
- Automatic fiscal receipts through the provider's API