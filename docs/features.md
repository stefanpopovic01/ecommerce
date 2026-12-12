# E-Commerce Backend — Features We Have

Backend (Django API) features that are built and tested. The storefront and the staff dashboard (frontend) use these endpoints.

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

## 9. Staff Dashboard (API)
- Catalog management (products, variants, images, categories, collections)
- Stock management
- Order management, with only the actions valid for each order's state
- Shipping method management
- Discount code management, with usage per code
- Customer and staff user management (invite staff, deactivate, password reset)
- Roles: Administrator, Katalog, Magacin, Podrška, each with exactly the permissions its job needs

## 10. Performance & Technical
- Image delivery through a CDN (Cloudinary), uploaded straight from the browser
- Fixed number of database queries per page, tested (no slowdowns as data grows)
- Interactive API documentation (development only)
- 500+ automated tests, including real parallel-request tests

## 11. Security
- Rate limiting on login, registration, cart, checkout and discount codes
- Login tokens with rotation and logout (blacklist)
- Guest order links that can't be guessed or forged
- Database rules that refuse impossible data (negative stock, totals that don't add up)
- Staff permissions checked on every action
- Customers can only ever see their own carts and orders

---

## In progress (before launch)
- Login in httpOnly cookies, CSRF protection
- CORS, production settings (HTTPS, secure cookies), Django admin limited to the developer
- Error monitoring, dependency audit
- Deployment

## After launch
- Card payments (Stripe)
- Courier API integrations
- Automatic fiscal receipts through the provider's API