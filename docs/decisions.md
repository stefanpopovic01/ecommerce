# Decisions

Why the shop (backend and frontends) is built the way it is. One entry per decision: what we chose, and why.
Add to it whenever a choice isn't obvious from the code.

---

## Project-wide

**Cash on delivery first, Stripe later.** The shop launches with COD only. Card payments (Stripe) come after launch, so the order model already separates `status` from `payment_status`, and `payments` has a `provider` column (`cod` now, `stripe` later).

**Business logic lives in services, not views.** Views only translate HTTP to Python and back. Anything that changes stock, orders or money is a function in `services.py` / `inventory.py`, so the staff API, management commands and future integrations all go through the same rules.

**The database enforces what must never be wrong.** Totals that add up, stock that can't go negative, one active cart per customer, valid discount values: these are CHECK and UNIQUE constraints, not just Python checks. Serializers repeat the rules only to give readable 400 errors.

**Locks are always taken in the same order.** Checkout: cart → discount code → inventory (sorted by variant). Staff actions: order → inventory (sorted). One direction everywhere means no deadlocks.

**Schema conventions.** Text columns are `NOT NULL DEFAULT ''` (never NULL), JSON columns default to `{}`, "enums" are `varchar` + Django choices (no Postgres enum types, so a new value needs no migration), timestamps are `timestamptz`.

**Money.** `Decimal` everywhere, never float. Rounded half up (`ROUND_HALF_UP`). In API responses money is always a string (`"4430.00"`); anything returned outside a `DecimalField` is formatted by hand, because DRF would turn a raw Decimal into a float.

**Staff use the dashboard; the Django admin is for the developer.** Admin pages for orders are read-only, because every change must go through the services (status machine, stock, events).

**The admin is for superusers only, in two layers.** Dashboard staff have `is_staff` (the staff API's `IsAdminUser` needs it), and `is_staff` is exactly what Django's admin normally lets in. `SuperuserAdminLoginForm` (set through `UNFOLD["LOGIN"]["form"]`) refuses everyone else at login, with the same error as a wrong password, so no admin session is created and the admin never confirms a staff password. `has_permission` in `accounts/admin.py` checks every page, which also covers a session that already exists.

**The admin URL comes from `ADMIN_URL`.** A non-obvious path keeps bots and scanners away from the login form; it is not protection on its own. Settings refuse a malformed value with a `ValueError`, not `ImproperlyConfigured`, because `manage.py` swallows `ImproperlyConfigured` raised while loading settings and the message would never be shown.

**Times are the shop's time (`TIME_ZONE`, default Europe/Belgrade).** The database stores UTC; the time zone decides what "a day" is and how a time without an offset is read. With UTC, the staff filter `created_from=2026-12-14` missed an order placed at 00:30 that night in Belgrade, and a discount ending "2026-12-31T23:59" ended at 00:59 the next day. A zone name rather than "+01:00", so summer time (+02:00) is handled. It's an environment variable so a client in another country just sets it. API timestamps now carry the offset (`...+01:00` instead of `...Z`): the same moment, written differently. Frontend note: send times with an offset; a naive time in the hour that repeats when clocks go back in October is ambiguous (Django takes the first one).

**`LANGUAGE_CODE` stays English.** API messages are English; the Serbian frontend translates by the `code` that checkout and cart refusals carry. Switching Django to Serbian would translate only Django's and DRF's built-in messages, not ours, and mix two languages.

**The API schema is generated, never committed.** drf-spectacular builds it from the code: `/api/schema/` and the Swagger page `/api/docs/` in development (only with `DEBUG`), or `python manage.py spectacular --file schema.yml`. A committed copy went stale within days and nothing read it; a frontend generating types from it would have used the wrong shapes. `backend/schema.yml` is in `.gitignore`. If the frontend's build ever needs a committed file, add it back together with a test that fails when it's out of date. `manage.py check` builds the schema too, and the deploy-check test allows no warnings, so a schema problem fails the tests. That's how two serializers named `AddressSerializer` were found: the schema kept only one `Address`, so checkout's address had the saved-address shape. The checkout one is now `CheckoutAddressSerializer`.

---

## Catalog

**Products are archived, never deleted.** The staff API has no `DELETE` for products, even for staff with the delete permission. Stock history and orders reference their variants, so removal means `status = archived`, which hides the product from the shop while keeping its history intact.

**Variants are deactivated, never deleted.** Same reason: stock history and orders point at them. An active product's last active variant can't be deactivated; the product must be set to draft or archived first, so the shop never shows a product with nothing to buy.

**Product search ignores diacritics.** Many Serbian customers type without č, ć, š, ž and đ, especially on phones, and "krema za oci" found nothing while the product is "...očiju". The public search compares through PostgreSQL's `unaccent` (`search_fields = ["name__unaccent", "description__unaccent"]`); Django applies it to both the product text and the search, so diacritics in either don't matter. The extension is turned on by a migration (`catalog/0009`); it's a "trusted" extension, so the database owner can create it without being a superuser, as on managed databases. Limits: `unaccent` turns đ into d, so "dj" for đ doesn't match; and it can't use an ordinary index, which is fine for a shop's few hundred products (revisit with a trigram index if the catalog grows into the tens of thousands). The staff search is unchanged.

**Staff product search uses `Exists()` for SKUs.** Searching variant SKUs through a join multiplies rows and inflates the annotated stock totals. A subquery leaves the totals untouched.

**Stock and prices have separate permissions.** Editing a variant (`change_productvariant`) doesn't allow changing its stock (`change_inventory`), so catalog staff and warehouse staff can be given different access. Stock only changes through the receive and adjust endpoints, never directly, including in the Django admin, so every change is in the stock history.

**Images upload straight from the browser to Cloudinary.** The backend only signs each upload and then stores the returned `public_id`; files never pass through our server. The API secret never leaves the server, and the signature covers the folder and expires after about an hour. Only images in the `products/` folder can be attached.

**Only JPG, PNG and WebP can be uploaded.** Cloudinary's image upload also takes SVG (which can carry scripts), PDF, PSD, TIFF and more. A copied signature (valid an hour, not single-use) or a stolen staff login could otherwise put a phishing SVG or PDF on the client's Cloudinary account, under a URL that looks like the shop's. `allowed_formats` is part of the signed parameters, so the browser can't drop it or widen it without breaking the signature. Cloudinary checks the file's real content, not its name (`.jpeg` counts as jpg). Our tests check only that the list is signed; that Cloudinary then refuses other files is Cloudinary's documented behaviour, not something we can test without calling it. iPhones save photos as HEIC, and an upload straight from one is refused: the dashboard should say "JPG, PNG or WebP only". If the client's staff often hit this, adding `heic` is a one-word change; Cloudinary can serve it as WebP or JPEG.

**At most 10 photos per product.** A product page shows every photo, so more than ten is a slip (a folder uploaded twice), not a gallery, and each file takes space on the client's Cloudinary account. `ProductImage.MAX_PER_PRODUCT` is checked where a photo is attached to a product (`POST /api/staff/images/`): the upload signature isn't tied to a product, so that's the first place that knows which product it's for. The check locks the product's row (`select_for_update`) before counting. Without the lock, two photos attached at the same moment would both count 9 and both be saved; `test_image_limit_concurrency.py` shows 5 at once all getting in without it, and exactly 2 with it. The same lock keeps two new photos from taking the same position. In the Django admin, `max_num` only hides the "add another" row, so the inline also sets `validate_max`, which refuses a save over the limit. A refused attach leaves the file on Cloudinary with nothing pointing to it; the dashboard should check the count before uploading, so this only happens in a race.

**Collection pages keep the order staff chose.** Products in a collection carry a position, and `?collection=` sorts by it by default. The filter uses `Exists()`/`Subquery()` rather than a join, so price and stock totals stay correct.

**The starter catalog can be loaded on production, once.** `seed_catalog` fills a database that has no products and refuses as soon as there is any product, so the first run on a fresh server fills it and every later run, by mistake or not, changes nothing. There's no setting to switch it off afterwards, so nobody can forget to. Only `--reset` deletes, and it refuses whenever `DEBUG` is False. Nothing runs the command automatically; it's typed by hand once. Photos upload before anything is deleted or written, and reset plus seed run in one transaction, so a failed upload or error leaves the old catalog as it was. Each photo gets a fixed Cloudinary `public_id` with `overwrite=False`, so seeding again reuses the file instead of storing copies. When a client's real products arrive, the starter products are archived or removed deliberately, not with `--reset`.

**The catalog data is separate from the command.** `catalog/seed_data.py` holds only data, so a shop in another niche gets its own catalog by replacing that file. Attribute keys are stored the way the shop shows them (`"Zapremina"`, `"Tip kože"`), so the storefront prints them as labels without knowing the niche. Starter photos are free stock photos (Pexels and Unsplash, both free for commercial use) and must show no real brand: a product page showing someone else's logo is misleading, and neither license covers trademarks in a photo. They come from one photographer where possible (Polina Tankilevitch on Pexels), because a grid mixing several photographers' light and props looks like a reseller, not one brand. Each entry stores the full image URL, so the seed command doesn't care which site a photo comes from; a client's own photos work the same way.

**Product details don't keep the order they were typed in, for now.** A product's `attributes` (Upotreba, Tip kože, Ključni sastojci) are a JSON object, stored by PostgreSQL as `jsonb`, which sorts an object's keys by its own rule (shorter first) instead of keeping them as written. The product page shows its panels in that order, so the shop can't choose which comes first. Accepted for now: nothing is lost, and the order is stable. If it starts to matter, store the details as a list of `{"name", "value"}` pairs (lists keep their order) or as rows with a position, which would also give the Django admin a proper table instead of a JSON box.

**Homepage product rows are collections the shop flags.** A collection has `show_on_home` (off by default), and `GET /api/collections/?show_on_home=true` returns the flagged, active ones in their `sort_order`. The shop owner decides what the homepage shows by ticking a box, with no code change. It's off by default because collections also serve campaigns and menus, and a new one shouldn't appear on the homepage just because it exists. The filter lives on the server rather than in the frontend, so every client gets the same rule. The storefront fetches each row's products with the existing product filter: one extra call per row is fine for a few rows, and it keeps the collection endpoint from also having to carry products.

---

## Staff groups

**Groups are defined in code.** Groups are created with `python manage.py setup_groups`, not clicked together in the admin, so every client's copy gets the same groups: Administrator, Katalog, Magacin, Podrška. The command sets each group's exact permission list on every run, so the code is the single source of truth.

**What each group does.**
- Administrator: everything, including payments and discount codes.
- Katalog: products, prices, photos, categories, collections. No orders.
- Magacin: stock, plus packing, shipping, delivering and returns (`fulfill_orders`).
- Podrška: reads customers and products, confirms, cancels and edits orders, internal notes (`manage_orders`), sees shipping methods.

---

## Cart

**The cart checks stock but doesn't reserve it.** Adding to cart only confirms the quantity is available right now (on hand − reserved). Stock gets reserved at checkout. Reserving on add-to-cart would let abandoned carts lock up stock for days, and anyone could empty the shop by filling carts. The trade-off: two people can have the last item in their carts and only the first to check out gets it. The cart response flags this (`issue: "out_of_stock"` / `"not_enough_stock"`) so the frontend can warn before checkout.

**Carts always show the current price.** `price_at_add` is stored only to tell the customer "the price changed since you added this" (`price_changed`). Totals use today's price. The price that's legally binding gets frozen on the order, not the cart.

**Guest carts use a random token, not a session.** A guest cart is found by the `X-Cart-Token` header (32 random bytes, unguessable). The frontend stores it and sends it back. Logged-in customers don't need a token; their cart is found through their account, so it follows them across devices. CORS must allow the `X-Cart-Token` header.

**Merging after login is an explicit call.** After login the frontend calls `POST /api/cart/merge/` with the guest token (after register too, which also logs in). Guest quantities are added to the customer's cart, capped at available stock (the customer's own quantities are never reduced), items no longer for sale are dropped, and the guest cart is marked `converted` so its token stops working. Calling it twice changes nothing. Kept out of the login view so login stays about authentication only.

**One active cart per customer, enforced by the database.** A partial unique constraint (`user` where `status = 'active'`) plus a check that every cart has a user or a token. Old carts stay as `converted`/`abandoned` rows instead of being deleted.

**Cart changes lock the cart row.** `add_item`, `set_quantity` and `merge_guest_cart` take `select_for_update()` on the cart. Without it, two fast clicks on "add to cart" both try to insert the same line and one fails on the unique constraint (tested: `test_cart_concurrency.py`).

**A cart change checks, under the lock, that the cart is still active.** The view loads the cart at the start of the request. If checkout of the same cart runs at that moment, the change waits for checkout's lock, and by then the cart is converted. Before, the item was still written: the customer saw it accepted, but it was in no order and no active cart. Now `add_item` and `set_quantity` read the status from the locked row and refuse; the frontend reloads the cart. Removing a line isn't checked: it can't affect the order, which copied everything at checkout.

**Cart refusals carry a `code`, like checkout's.** `{"code", "detail"}` plus `available` or `max_quantity` where they apply: `unavailable`, `out_of_stock`, `not_enough_stock`, `over_limit` (the same words as a cart line's `issue`, so the frontend has one set of translations) and `cart_not_active` (reload the cart). The frontend translates by `code`; `detail` stays English, for developers. `code` is a required argument of `CartError`, so no refusal can go out without one. Still 400: the frontend acts on the code, not the status. Bad input (a quantity of 0, a missing field) keeps DRF's usual field errors.

**Old carts are cleaned up daily.** `python manage.py cleanup_carts`: guest carts are abandoned after 30 days untouched, customer carts after 90, empty guest carts are deleted after 7 days, abandoned carts after 180. Converted carts are never touched. An abandoned cart is never reopened: a customer who comes back after 90 days gets a new, empty cart, because prices and stock have moved on by then; the old row stays only for statistics until it's deleted. The age check is inside the UPDATE/DELETE itself, so a cart touched a moment ago is never caught.

---

## Shipping

**Couriers sit behind one interface, so the app isn't tied to any courier.** Orders and the dashboard only call `get_provider(code)` and the `CourierProvider` methods (`create_shipment`, `get_label`, `track`, `cancel`) in `shipping/couriers.py`. Each courier is one class registered in `PROVIDERS`. The `manual` provider (staff type in the tracking number from the courier's own website) works with any courier, so every shop can launch without an integration. A real courier means writing one adapter, with its API keys in that client's environment variables. The interface will probably change a bit when the first real adapter is written. That's expected.

**The list of couriers lives in code, not in the database or in model choices.** A method's `courier` is checked with a validator against `PROVIDERS`, not with `choices=`, so adding a courier needs no migration. Staff can't pick a courier that has no adapter.

**Shipping price is flat, with an optional free-shipping threshold.** `price_for(subtotal)` is the single place that rule lives. "Free over" means *at least*: 5000 exactly ships free. The threshold is checked against the subtotal after the discount, so a code can't push a cart below the threshold and still ship free. Weight or zone pricing gets added only when a client needs it.

**Delivery time is stored as numbers.** `estimated_days_min` / `estimated_days_max` (working days), not text, so the frontend formats it consistently and can later show actual dates. `description` is only for what days can't say ("Samo za Beograd", pickup hours).

**Shipping methods are deactivated, never deleted.** Old orders point to them. Orders also keep their own copy of the name and price, so editing a method never changes past orders.

**In-store pickup is just a method with `requires_address = False`.** Checkout skips the delivery address for it. Pickup orders go packed → delivered (collected in the shop) and are never shipped.

**Delivery only within `SHIPPING_COUNTRIES`.** Serbia by default. Billing addresses can be in any country.

---

## Orders

**Guest checkout is allowed.** Orders keep their own email, phone and addresses, so they don't need an account.

**Orders are snapshots.** Product names, SKUs, attributes, prices, image, addresses and the shipping method's name are copied onto the order. Editing products or the customer's saved addresses never changes a past order. `variant` stays as a real foreign key only for stock and reports.

**Order numbers are random.** `SR-7K4M9Q`: a prefix from settings plus 6 characters without look-alikes (no 0/O/1/I/L), from `secrets`. They reveal nothing about how many orders the shop has, and can be read over the phone. The number is inserted and retried on collision inside a savepoint; never "check first, then insert".

**Status and payment are separate.** `status` (pending → confirmed → packed → shipped → delivered, plus cancelled and returned) tracks the package; `payment_status` (unpaid → paid → refunded) tracks the money. A COD order can be delivered and still unpaid until the courier pays out.

**Phone is required.** Couriers call before a COD delivery. Phones are stored in E.164 (`+381601234567`).

**Billing address is "same as shipping" by default.** Checkout copies the shipping address unless the customer gives a separate one. No company fields (PIB) yet.

**Totals must add up, checked by the database.** `grand_total = subtotal − discount_total + shipping_total`, `line_total = unit_price × quantity`, discount never above subtotal, PDV never above the total. A math bug fails loudly instead of saving a wrong order.

**PDV is included in prices, never added.** `tax_total` is the PDV inside the grand total (`grand_total × rate / (100 + rate)`), shown on the order and in emails. The rate comes from `settings.PDV_RATE` and is copied onto each order (`tax_rate`), so a future rate change never rewrites old orders. The fiscal receipt is the legal number; ours is for display.

**`order_events` is the one timeline.** Status changes, payment changes, shipments, receipt numbers and internal staff notes are all rows in `order_events`, with who did it.

**`reserved_until` comes back with Stripe.** It only makes sense for card payments, where an order exists before it's paid.

---

## Checkout

**Checkout is one transaction, all or nothing.** It locks the cart, re-reads everything (stock, prices, products still for sale, shipping method, discount code), creates the order, takes the stock, writes items, payment, usage and the first event, and marks the cart converted. Any failure rolls all of it back.

**Lock order: cart → discount code → inventory (sorted by variant).** Same order in every checkout, so no deadlocks (tested with opposite-order carts in parallel).

**A transaction alone doesn't stop races; the locks do.** Postgres runs at Read Committed, so two transactions can read the same stock at once. `select_for_update()` makes the second one wait and re-read. The CHECK `quantity >= 0` on inventory is the safety net.

**COD stock leaves the shelf at checkout.** As two logged steps, reservation then sale, both linked to the order. Stripe will later use the same split: reserve at checkout, sell on payment.

**Double submit returns the first order.** `orders.cart_id` is unique. A checkout of an already-converted cart returns the existing order with 200 instead of creating a second one or an error, so a lost response or a double click never confuses the customer.

**`expected_total` is required.** The frontend sends the total it showed. If today's prices give a different total, checkout refuses with `price_changed` and the new numbers, so a customer is never charged a price they didn't see.

**Totals come only from the backend.** `POST /api/checkout/preview/` returns what checkout would charge (with shipping and the discount code). Preview and checkout share the same helpers, so they can't disagree. The frontend never calculates money.

**Checkout error responses.** Every refusal has a `code` for the frontend. 409 when the world changed since the customer looked (`price_changed`, `out_of_stock`, `unavailable`), 404 for an unknown cart (`cart_not_found`, also for someone else's cart), 400 for bad input and unusable discount codes. Also 409 `over_limit` (a line above the per-line limit) and 429 `too_many_open_orders` (see Fake orders).

**Fake orders: limits on cash-on-delivery checkout.** Checkout needs no account and no payment, and stock leaves the shelf at once, so a script could "buy" the whole shop: real customers see "sold out" until staff cancel every fake order by hand, and the shop sends order emails to whatever addresses the script typed. Three limits make that slow and noisy instead of trivial:
- At most `CHECKOUT_MAX_OPEN_ORDERS` (3) pending orders per customer, where "customer" is the same email (any letter case), the same phone or the same account, so changing one of them doesn't help. Staff confirm new orders by phone; confirmed and cancelled orders don't count. Refused with 429 and the limit. A retried checkout of an already ordered cart still gets its order back.
- At most `CART_MAX_QUANTITY_PER_LINE` (10) units of one variant. Checked when adding (also when quantities add up), when changing a line and when merging a guest cart, and again at checkout for lines added before the limit existed or was lowered (the cart shows them as `over_limit`).
- Checkout is throttled at 30/hour per IP (it was 10/min). Not lower: many customers on Serbian mobile networks share one IP.

Both numbers come from the environment, so a shop that sells in bulk can raise them without code changes. The open-order count is not locked: two checkouts at the same moment from different carts can end one order over the limit. Acceptable: the point is stopping hundreds of orders, not being exact. A determined attacker with many phone numbers and IPs still gets through; that needs a captcha or online payment, later if it ever happens.

---

## Customers seeing their orders

**Customer order URLs use the order number.** `/api/orders/SR-7K4M9Q/`. The queryset is scoped to the user, so someone else's number is simply a 404.

**Guests see their order through a signed link.** `django.core.signing`, salt `orders.guest-access`, no expiry. The token is the order id signed with `SECRET_KEY`: readable, but unforgeable without the key. It opens only guest orders. The guest view hides the phone and masks the email, because the link can be forwarded. The API takes the token in the `X-Order-Token` header (`GET /api/orders/guest/`), never in its URL, and answers with `Cache-Control: no-store`.

**Guest orders are not attached to an account** if the guest registers later.

**Customers never cancel.** They call or email the shop; staff cancel.

**Deleting an account keeps its orders.** The user row goes, with its addresses, Google link and cart (its tokens are blacklisted first), but `Order.user` is `SET_NULL`: the shop still needs the order for accounting, returns and the fiscal receipt, and an open order still has to be shipped. So the order's own copy of the email, phone and addresses stays, and staff see it with no account (`customer_account: null`). This is personal data that outlives the account, kept because the records must be; how long, and when old orders could be anonymized, is a question for the client's accountant, not decided here. From then on the order counts as a guest order: emails sent after the deletion (shipped, cancelled) carry the guest link, which works, while the account link in the earlier confirmation email no longer leads anywhere. The end-to-end account flow test covers this.

---

## Staff order management

**The status machine lives in one place.** `ALLOWED` and `allowed_moves()` in `orders/services.py`. Every change goes through `_move()` under a row lock and writes an `OrderEvent`. The staff order detail includes `allowed_actions`, computed from the same rules, so the dashboard never duplicates them.

**Cancel** (pending, confirmed or packed): a reason is required, stock goes back on the shelf, the pending COD payment becomes failed. The reason stays internal and is never emailed.

**Return** (from shipped = came back undelivered, or delivered = 14-day withdrawal): restocks unless staff say the goods are damaged (`restock = false`). From shipped, the pending COD payment becomes failed, as with a cancel: the courier collected no cash. From delivered it stays as it was.

**Payments.** Mark paid only when the courier collected the customer's cash: shipped, delivered, or returned after delivery while the payout was still on its way (Serbian couriers pay out days later, and a withdrawal can come first). Without that last case, such an order could be neither marked paid nor refunded. A returned order with a payment still pending is exactly that case, because a return from shipped fails the payment; so no separate "was it delivered?" check. Refund only for paid orders that were returned. A cancelled order is never paid: cash on delivery is paid only after shipping, and cancelling works only before it. When card payments come, cancelling a paid card order will refund through the payment provider, not through this manual action.

**Staff can edit phone, addresses and note until the order is packed.** Each edit writes an event listing what changed. Items and quantities can't be changed after checkout.

**Three order permissions, matching real jobs.** `manage_orders` (confirm, cancel, edit, notes), `fulfill_orders` (pack, ship, deliver, return, receipt number), `manage_payments` (mark paid, refunded).

**Staff action errors.** 409 when the order's state doesn't allow it (often a colleague just changed it: reload), 400 for bad input.

---

## Fiscal receipts

**Receipts are issued by hand, for now.** Staff issue the fiscal receipt in the shop's own fiscal system and print it into the box, as they do today. We never generate fiscal receipts ourselves; only an approved provider may.

**The order stores the receipt number.** Optional when packing, or added and corrected later (`POST .../fiscal-receipt/`), with the old number kept in the timeline. `?missing_receipt=true` lists packed, shipped or delivered orders without one. A refund receipt for a return references this number.

**Automatic receipts are a later improvement.** Through the provider's API, plugged in at the pack step, behind a provider interface like couriers.

---

## Order emails

**Three emails: confirmation, shipped, cancelled.** Plain text, same style as the account emails, sent with `send_mail`.

**Sent with `transaction.on_commit(..., robust=True)`.** A rolled-back checkout or action sends nothing; a mail server failure is logged and never breaks an order. A retried checkout returns before the email, so it's never sent twice.

**Account emails that follow a save are robust too.** The verification email after registering and the staff invite run through `on_commit(..., robust=True)`. Before, a mail server failure left the account saved but answered 500, and trying again said "email already exists". Now the request succeeds and the failure is logged (and reaches Sentry). The customer can ask for a new verification link; for a staff member who never got the invite, the administrator sends a password reset, which works the same way. Emails sent on their own, with nothing saved before them (resend verification, the deletion link, staff sending a reset or a verification email), answer 503 `{code: "email_not_sent"}` when the mail server fails (`accounts/mail.py`): nothing was wrong with the request, and retrying works once the server is back. Only `OSError` is caught (refused connections, timeouts, DNS, every SMTP error); any other exception is a bug and stays a 500. The failure is logged with the user's id, so it still reaches Sentry. The throttle counts the attempt before the view runs, so during a long outage a customer can use up their retries; rare enough to accept.

---

## Discount codes

**Codes are typed at checkout, nothing is stored on the cart.** The preview endpoint shows the discounted totals; checkout takes the same `discount_code` and checks it again under the lock.

**What a code does.** Percentage or fixed amount off the items only (fixed capped at the subtotal); free shipping sets shipping to 0. Codes apply to all items, including items already on sale. One code per order.

**Codes are case-insensitive.** Stored uppercase (enforced by a CHECK), 3–50 characters, A–Z 0–9 - _ only.

**Limits.** Minimum order (subtotal at least X), start and end dates, total uses and uses per customer (works for guests too, see below). Cancelled orders don't count toward the limits; returned orders do. The field is still called `usage_limit_per_email` so the migration stays small.

**"One per customer" means same mailbox or same phone.** Comparing emails as typed was easy to get around: `marko+1@gmail.com`, `m.arko@gmail.com` and `marko@googlemail.com` all land in one inbox. So each usage also stores `email_key`: lowercase, `+tag` cut off on every domain, and for Gmail the dots removed and googlemail.com folded into gmail.com. Dots on other domains are kept, because there `ana.b` and `anab` can be two different people. `email` stays as the customer typed it, since that's what staff see. On top of that, checkout counts earlier uses on orders with the same phone number, so a fresh email alone doesn't work either. The preview doesn't have the phone yet, so it checks only the email; checkout checks both under the lock.

What's left: a new email *and* a new phone number still gets through. Closing that needs accounts or payment-card matching, which a small shop doesn't need. The cap on open unconfirmed orders (see Fake orders) limits how much one person can do at once anyway.

**Migrations keep frozen copies of helper code.** `0002_usage_email_key` fills `email_key` for existing rows with its own copy of the `email_key` function, not an import from `discounts.services`. If the function changes later, the old migration must still do exactly what it did the first time it ran on a database.

**The last use can't be taken twice.** The code row is locked inside checkout before counting (tested with six parallel checkouts on a one-use code).

**Used codes are history.** They can't be deleted (409: deactivate instead), and their code, type and value can't change. Dates, limits and the active flag can.

**`discount_usages` is the only link between an order and its code.** No `orders.discount_code_id`; the order keeps the code text as a snapshot.

**Administrator only.** Codes affect revenue directly.

**The preview is throttled at 30/min** so it can't be used to guess codes.

---

## Security

**Account email links carry their token after `#` too.** Email verification (`/nalog/potvrda-emaila`), password reset (`/nalog/nova-lozinka`), account deletion (`/nalog/brisanje`) and the staff invite all link as `...#uid=...&token=...`, for the same reason as the guest order link: the part after `#` never reaches a server log or a `Referer`, and a valid reset or deletion link is a key to the account. The storefront page reads uid and token, then removes them from the address bar (`takeLinkToken` in `lib/account.ts`), so they don't stay in the browser's history or in a shared screenshot. `core.privacy` also redacts any `uid=...&token=...` from logs and error reports; before this, these tokens weren't redacted at all. The paths are constants in `accounts/services.py`.

**Login tokens move to httpOnly cookies.** JavaScript can't read them, so an injected script can't steal a login. Access token cookie on `/api/`, refresh token cookie only on the refresh endpoint. `Secure`, `SameSite=Lax`. The `Authorization` header keeps working (tests, a future mobile app); it doesn't weaken anything, because no JavaScript holds a token anymore.

**Cookie login comes with CSRF protection.** `SameSite=Lax`, Django's CSRF token (`csrftoken` cookie copied into an `X-CSRFToken` header on POST/PATCH/DELETE), and the `Origin` check against `CSRF_TRUSTED_ORIGINS`. GET requests never change data.

**Frontend and API are on the same site.** For example `www.shop.rs` and `api.shop.rs`, which `SameSite=Lax` cookies need.

**Token lifetimes.** Access 10 minutes (the frontend refreshes silently), refresh 14 days, with rotation and the blacklist.

**A password change or reset invalidates every earlier token at once (`CHECK_REVOKE_TOKEN`).** The blacklist only covers refresh tokens; access tokens are never looked up, so without this a stolen access token would keep working for up to 10 minutes after the password change, exactly when it matters. Each token carries a fingerprint of the user's stored password hash (`hash_password` claim, MD5 of the hash, not of the password), compared on every request at no extra query. Refresh checks it too (`RevokeCheckingTokenRefreshSerializer`; simplejwt doesn't), so the frontend gets one clean 401 `password_changed` instead of a refresh loop. Side effect: when Django re-hashes a password after an upgrade (more PBKDF2 iterations), that user's other devices are logged out once.

**Guest cart tokens and guest order links stay as they are.** They open a cart or one order, not an account.

**CSRF is checked only when the login came from the cookie.** A browser attaches cookies to every request on its own, even ones started by another site; it never adds an `Authorization` header by itself. So `CookieJWTAuthentication` runs Django's CSRF checks for cookie requests and skips them for the header. It has to do this itself because DRF marks every API view csrf-exempt.

**The frontend gets the CSRF token from `GET /api/auth/csrf/`.** It sets the `csrftoken` cookie and also returns the token in the body, so frontend code on `www.shop.rs` never has to read a cookie belonging to `api.shop.rs`. The frontend keeps it in memory and sends it as `X-CSRFToken`.

**Login checks CSRF too (login CSRF).** Nobody is logged in yet, but without the check a hidden form on another site could log the visitor's browser into the attacker's account, and whatever the visitor saved (addresses, orders) would be readable by the attacker. Same for Google login and register, which log the visitor in too.

**Cookies are host-only by default.** Without `COOKIE_DOMAIN` only the API's own host receives them. Set it to `.shop.rs` only if the Next.js server ever needs the login for server-side rendering.

**Refresh and logout live under `/api/auth/token/`, the refresh cookie's path.** The browser sends the refresh token to those two endpoints and nowhere else. That's why logout moved from `/api/auth/logout/` to `/api/auth/token/logout/`.

**A failed refresh does not clear the cookies.** With two tabs refreshing at once, one gets new cookies and the other fails, because the token both sent was just blacklisted by rotation. If the failure cleared the cookies, it would delete the fresh ones and log the user out. A dead refresh cookie is useless and expires on its own.

Frontend note: after a 401 from refresh, retry the original request once before showing "logged out". The losing tab's 401 usually means another tab just refreshed, and the browser already holds that tab's new cookies. Only if the retry also gets a 401 is the user really logged out.

**A refresh token rotates only once, even when sent twice at the same moment.** simplejwt checks the blacklist, then a few queries later blacklists the old token and issues a new one, with no lock. Two requests with the same token could both pass the check and both get a new refresh token. That defeats rotation: an attacker with a copied token who refreshes at the same moment as the real user keeps a live token for 14 days. Refresh now runs in one transaction that first locks the token's `OutstandingToken` row (`select_for_update`, by `jti`) and checks the blacklist again after the lock (`lock_refresh_token` in `accounts/services.py`). The second request waits a few milliseconds and then gets a 401. Logout takes the same lock, so a refresh arriving while logout is blacklisting the token can't get a new one out. Only one row is locked, and only for that token, so there's no deadlock risk and no other user waits.

Not done: treating reuse of an old refresh token as theft and revoking all of the user's tokens ("reuse detection"). simplejwt doesn't support it, and on flaky mobile networks, where a request is retried after its response was lost, it would log real users out. Worth revisiting if accounts ever hold something more valuable than order history.

**Logout always succeeds.** It blacklists the refresh token if it can and always clears both cookies, even if the token is missing, expired or already blacklisted.

**Tokens in the body only for clients that sent one in the body.** Refresh and logout also accept `{"refresh": "..."}` (tests, a future mobile app); such a client already holds tokens in its own code, so refresh returns the new pair in the body. Browser responses never contain tokens. Login always uses cookies; a mobile app will need its own login variant.

**CORS: only our own frontends may read API responses.** The browser lets any page send requests to the API but only lets JavaScript read the answers if the API allows that origin. `CORS_ALLOWED_ORIGINS` is an exact list (never `*`), with credentials so cookies go along, the `X-Cart-Token` and `X-CSRFToken` headers allowed, and only for `/api/` (never the admin). CSRF stops other sites from forging writes; CORS stops them from reading, for example a customer's profile or the CSRF token from `/api/auth/csrf/`. CORS is enforced by the browser, not the server: curl and servers can still call the API, which is why authentication and permissions stay the real protection.

**One `FRONTEND_ORIGINS` variable feeds both `CSRF_TRUSTED_ORIGINS` and `CORS_ALLOWED_ORIGINS`.** They answer different questions (who may send us writes, who may read our responses), but here the answer is the same: our storefront and dashboard. Two variables would drift apart on some server, and "CORS works but every POST is 403" is confusing to debug.

**The API accepts JSON only.** An HTML form on another site can send form-encoded, multipart or plain-text bodies without a CORS preflight, but not JSON. With `JSONParser` as the only parser, such a request is refused with 415 before it reaches any view. Defense in depth: the anonymous endpoints without CSRF (register, password reset, guest cart and checkout) are already throttled or need the `X-Cart-Token` header, which a form can't set. Nothing accepts files; images go straight to Cloudinary.

**Every view states who may use it; the default is "logged in".** `DEFAULT_PERMISSION_CLASSES` is `IsAuthenticated`, so a view that forgets `permission_classes` is closed rather than open to everyone (DRF's own default). On top of that, `core/tests/test_view_permissions.py` walks every URL and fails if a view relies on the default at all, if a staff endpoint lacks `IsAdminUser`, or if the set of public endpoints differs from the list in that test. Making something public is a deliberate edit to that list, visible in review.

**Routers without the API root page.** `SimpleRouter`, not `DefaultRouter`: the latter adds a browsable page at each router's root, which listed the staff endpoints to anyone at `/api/staff/`. Nothing used it; the routes themselves are the same.

**Staff accounts can't be deleted by their owner, by any route.** `DELETE /me/` refused staff, but a staff member who signs in only with Google could request the deletion link and confirm it. Both the request and the confirmation now refuse staff (a link sent before they became staff stops working too). An administrator deactivates staff instead, which keeps their name on the orders and stock changes they made.

**Public auth endpoints ignore login cookies.** Register, login, Google login, refresh, logout, email verification, password reset and the deletion link have `authentication_classes = []`, so an expired access cookie can't turn them into a 401.

**Registering logs the customer in.** Register sets the same cookies as login and returns `{"user": ...}`. Login never required a verified email, so making the customer log in again right after registering protected nothing; it cost a second request, counted against the login throttle, and could leave a new account behind an error if that second request failed. Google login already worked this way. The verification email still goes out, and verifying stays optional. Frontend: fetch the CSRF token before register (as before login), then call `POST /api/cart/merge/` with the guest token, as after login.

**Registration says when an email is taken; we accept that.** Anyone can find out whether an email has an account here, because register answers "A user with this email already exists." Hiding it would mean the usual "check your inbox" flow for every signup, with an email to the existing owner instead, which is more code and a worse signup for real customers. For a clothing shop, knowing that someone has an account reveals little. The register throttle (10/hour per IP) keeps it slow to test lists of emails.

The other endpoints don't add a second way in. Login gives one message for a wrong password and an unknown email, and Django runs the password hasher even for unknown emails, so the timing matches too. Password reset always answers "If an account with this email exists…". Resending verification needs a login.

Smaller leaks we accept: checkout can answer `discount_already_used` or `too_many_open_orders`, which tells the sender something about that email's earlier orders. Both need a cart with real products and are throttled.

One known gap: password reset sends the email during the request, so for an existing account the answer comes back noticeably slower (the SMTP round trip). Moving emails to a background task (see Deployment notes) closes this as well.

Revisit if the shop ever sells something where being a customer is itself sensitive.

---

## Throttling

**All rates live in settings, with a reason next to each.** Visitors are counted per IP, logged-in users per account. Rates are not stricter on purpose: Serbian mobile networks put many customers behind one public IP (carrier-grade NAT), and tight per-IP limits would lock out real buyers during a sale.

**`X-Forwarded-For` is ignored unless `NUM_PROXIES` says otherwise.** A client can write anything into that header; trusted blindly, a new fake IP per request escapes every visitor limit (DRF's default when `NUM_PROXIES` is unset). Default 0: the connection's own address. Behind exactly one proxy you control, `NUM_PROXIES=1`: DRF takes the address that proxy appended, which a client can't forge.

**Counts live in a cache shared by all workers: the database cache.** Django's default in-memory cache belongs to one process, so with several workers each counts on its own (4 workers = 4x the limit) and a restart resets everything. The database cache needs no extra service (`createcachetable` once per database); `CACHE_URL` can point to Redis later. Tests use the in-memory cache, so clearing it needs no database and query-count tests count only our queries; one test runs on the database cache.

**Password and Google login share one `login` counter, 10/min per IP.** Token refresh has its own, 30/min.

**Password reset is limited per IP and per target email (3/hour).** Per IP alone, someone with many IPs could flood one person's inbox and hurt the shop's sender reputation. Unknown addresses count the same as registered ones, so a 429 reveals nothing; the cache key is a hash of the address.

**`DELETE /me/` (password check) shares the `account_deletion` limit.** Otherwise a stolen session could use it to test password guesses. GET and PATCH on `/me/` are not limited.

**The Django admin login is limited too (10/hour per IP).** DRF throttles don't run in the admin, so `SuperuserAdminLoginForm` uses a DRF throttle class directly: same cache, same IP logic. Checked before the password, so a throttled attempt can't test a guess.

**Failed logins are limited per account too (10/hour per email, across IPs).** Reverses the earlier "no per-account lockout": per-IP limits alone let someone with many IPs keep guessing one account, and staff accounts are worth that effort. Kept mild on purpose: only failures count; it's a sliding hour, not a permanent lock; it's checked before the password, so a refused attempt tests nothing; and a password reset clears it, which is the way back in for a customer someone locked out on purpose. An attacker who knows the email can still keep a customer locked out hour after hour; the answer to that is Turnstile, if it ever happens. Shared by the API login and the Django admin login form, so the guesses can't be split between them. In the admin, a staff member's right password counts as a failure too, because the form answers it like a wrong one. Unknown emails count the same way (no account enumeration), and the cache key is a hash of the email. The count is approximate under simultaneous requests, like DRF's throttles. (`accounts/login_limits.py`)

**No global limit for visitors.** Floods against public pages are the proxy's job (Cloudflare, nginx `limit_req` or the host); in Django, CGNAT would hit real customers.

---

## Logging and error monitoring

**No personal data in logs or error reports.** Emails, phone numbers, JWTs and guest order link tokens are replaced by `core.privacy.redact()`, the one place that knows what they look like. User and order ids, order numbers and amounts stay: they identify a record for debugging without saying who the person is. The realistic leak this closes: an SMTP error's text contains the recipient's address, in the order and password reset email paths.

**Logs go to stderr through a redacting filter.** The server (systemd or Docker) collects stderr. The filter redacts the message and the traceback before any handler writes them. Django's own handlers are replaced so its messages go through the same filter. Level from `LOG_LEVEL`.

**Errors go to Sentry (or GlitchTip), only when `SENTRY_DSN` is set.** `sentry-sdk` speaks to both, so the client can pick a hosted service (EU region recommended) or self-host without code changes. Error logs (`logger.exception`) become events, INFO logs only breadcrumbs; Sentry's separate "Logs" product stays off, so log lines aren't shipped wholesale. Performance tracing is off unless `SENTRY_TRACES_SAMPLE_RATE` says otherwise.

**What Sentry may collect is restricted twice.** First `data_collection` (sentry-sdk 3.x): no user info, cookies, bodies, query strings, SQL values or stack frame variables. Then `before_send` keeps an allowlist of request fields (method, redacted URL, a few harmless headers) and redacts exception and log messages; SQL breadcrumbs are dropped. Tests prove Sentry's own filters are not enough: without `before_send` the email reaches the event.

**Stack frame variables are off.** They are where most personal data hides (serializer data, user objects). The trace with file, line and source context is usually enough. Source context (the surrounding lines of code) stays on: it shows our code, not customer data.

**The guest order token travels in a header, not the API's URL.** Server access logs (nginx, the hosting provider's) record every URL but not headers, so the token, which opens the order for as long as it exists, stays out of them. Sentry never gets it: our header allowlist drops it, and sentry-sdk itself masks any header named like a token. The email link carries the token after `#` (`/porudzbina#<token>`; customers get `/nalog/porudzbine/<number>`), not in the path. A browser never sends the fragment to any server and never puts it in a `Referer`, so the frontend host's access logs and any analytics on the page don't see it either. The trade-off: the page can't be rendered on the server with the order in it, which a private order page doesn't need. `core.privacy` redacts both forms, `#` and the older path. The storefront page reads `location.hash`, sends it as `X-Order-Token`, and sets `Referrer-Policy: no-referrer` as a second layer. The paths are Serbian like every storefront address; `GUEST_ORDER_PATH` in `orders/emails.py` and the pattern in `core.privacy` change together.

---

## Production settings

**One settings file, driven by the environment, with production-safe defaults.** `DEBUG` is off, cookies are `Secure`, http redirects to https and HSTS is on unless the environment says otherwise; local development turns the comfortable things back on in `.env`. A forgotten variable means "safe but maybe inconvenient", never "debug mode in production". No dev/prod split: the classic mistake there is running production with the dev settings module, and two files drift apart.

**`SECRET_KEY` only from the environment, never from code.** The key that used to be hardcoded is in the git history and must never be used. Startup stops if the key is missing (a `ValueError`, for the same reason as `ADMIN_URL`).

**Rotating `SECRET_KEY` uses `SECRET_KEY_FALLBACKS`.** New key in `SECRET_KEY`, old one in the fallbacks: guest order links, password reset links and admin sessions signed with the old key keep working; remove the old key after a while. simplejwt ignores fallbacks, so a rotation logs everyone out of the API. That is acceptable, and right after a leak it's what you want.

**HSTS starts at 1 hour.** Browsers remember it and can't fall back to http if HTTPS ever breaks, so it starts small; raise `SECURE_HSTS_SECONDS` to a year (`31536000`) once HTTPS is confirmed working after launch. `includeSubDomains` only covers subdomains of the API's own host. Preload is silenced (`security.W021`): it is decided for the whole domain by its owner, not by an API on a subdomain.

**Forwarded headers are trusted only when asked (`BEHIND_HTTPS_PROXY=True`).** Behind a proxy Django sees plain http and must trust `X-Forwarded-Proto`, but only a proxy that always sets that header itself makes it safe; otherwise any client could claim https.

**No browsable API in production.** JSON only when `DEBUG` is off: one less HTML surface on the API domain, and it doesn't list the endpoints to whoever browses there.

**`check --deploy` warns about the default admin path** (`accounts.W001`).

---

## Secrets and configuration

**Every variable is listed in `backend/.env.example`, and a test keeps it that way.** Grouped into required, email, development only, production and optional, each with a one-line explanation and a placeholder, never a real value. A test compares it with every variable `settings.py` reads, so a new setting can't be added without documenting it.

**Required values stop startup with a clear message.** `required()` in settings raises `ValueError`. django-environ's own `ImproperlyConfigured` was swallowed by `manage.py`: with `CLOUDINARY_URL` missing, `check` said "no issues" and exited 0. Required: `SECRET_KEY`, `DATABASE_URL`, `CLOUDINARY_URL`, `GOOGLE_CLIENT_ID`, `DEFAULT_FROM_EMAIL`, `FRONTEND_URL`, `DASHBOARD_URL`, and the SMTP host, user and password unless email goes to the console. An empty value counts as missing.

**`FRONTEND_URL` and `DASHBOARD_URL` have no default.** They go into every email link (password reset, verification, guest orders). The old `localhost` default would have quietly sent customers broken links from a server where someone forgot them.

**The SMTP server comes from the environment.** `EMAIL_HOST` and `EMAIL_PORT` (default 587, STARTTLS), so switching each client to their own transactional provider needs no code change. `EMAIL_BACKEND=console` prints emails to the terminal: local development needs no mailbox and doesn't send real mail.

**Deploy checks for our own settings** (`core/checks.py`, run by `check --deploy`): `core.W001` empty `FRONTEND_ORIGINS`, `core.W002` email link URLs that aren't public https, `core.W003` `COOKIE_SECURE=False`, `core.W004` no `SENTRY_DSN`. Django's own checks already cover `DEBUG`, `ALLOWED_HOSTS`, a weak or `django-insecure-` secret key and HSTS. `core` is a registered app (no models) only so Django loads these checks.

**Tests need no real credentials.** The suite passes with a `.env` copied from `.env.example` plus a real `DATABASE_URL`. The settings tests set every value they rely on themselves.

**The repository is public.** Checked December 2026: no `.env` was ever committed and none of the current secrets appears anywhere in the history. The only secret in the history is the original `django-insecure-` key, which must never be used (`check --deploy` would flag it anyway). Because the repo is public, the example admin path in the code and docs (`upravljanje-7k3m/`) is public too: pick a different one on every server. If a real secret is ever committed, rotate it first; rewriting history doesn't help once it has been pushed.

---

## Dependencies

**Direct dependencies in `requirements.in`, everything pinned in `requirements.txt` by pip-tools.** The old file was a flat `pip freeze`: our 14 choices, 25 packages they pulled in and the test tools all looked the same, so nobody could tell why a package was there or what an upgrade would touch. Now `requirements.in` lists only what our code imports, and `pip-compile` writes the full pinned list with a `# via` comment on every package. `requirements.txt` is never edited by hand.

**`~=X.Y.Z` in `requirements.in`.** Patch releases, where security fixes land, are allowed; a new minor version is a deliberate edit. The floor is raised whenever a version below it is known to be vulnerable (Django is at `~=6.1.4` for that reason).

**Hashes in the production file.** `pip install --require-hashes` refuses any file whose hash differs from the pinned one, so a tampered package uploaded under an existing version number won't install. The price: the file is long and can only be changed with `pip-compile`.

**Test tools live in `requirements-dev.in`/`.txt`, never on the server.** The dev file is constrained by `requirements.txt` (`-c`), so packages used by both have the same version in development and production. No hashes there: it only runs on developer machines.

**Tests run in random order, and coverage is measured on request.** `pytest-randomly` shuffles the order on every run and prints the seed (`Using --randomly-seed=...`); a test that fails only in some orders depends on what an earlier test left behind, and `pytest --randomly-seed=<seed>` reproduces that order. `pytest --cov` measures coverage with the settings in `.coveragerc` (branch coverage, our code only); it isn't on by default because it slows the run. Coverage is for finding untested paths, not a number to reach. The checks in `core/checks.py` show as untested because their tests run `manage.py check` in a subprocess.

**`pip-audit` checks both files against the public advisory databases.** Run it before every deploy and after any compile. It sends only package names and versions. The first audit (December 2026) found and fixed certifi (a compromised certificate authority; affects our outgoing HTTPS to Google, Cloudinary and Sentry), Django 6.1.2 to 6.1.4 (nine issues, mostly GeoDjango and admin features we don't use; the closest was SQL injection in `range`/`in` on JSON key transforms) and pyasn1 (CPU exhaustion on crafted input; not reachable from our code). Each upgrade was its own compile with the full test suite after it.

**Upgrading a package:** `pip-compile --generate-hashes --upgrade-package <name> requirements.in`, then `pip-compile requirements-dev.in` and `pip-sync requirements.txt requirements-dev.txt`, then the tests. The diff shows only that package's lines.

**CI checks every push on a fresh machine (`.github/workflows/ci.yml`).** GitHub Actions, on every push to `main`, every pull request, and weekly. The tests job runs what we run by hand: install (production file with hashes, then the dev file; separately, because pip demands hashes for every file in a command once one has them), `check`, `makemigrations --check`, the schema validation, `check --deploy` with production-like values, and the whole suite with coverage, on PostgreSQL 18 like development. The audit job runs `pip-audit` on each file; it also runs on Monday mornings, because advisories get published while the code sits still. Every value in the workflow is fake: the tests reach no outside service, so no real secret is stored in GitHub. The job's token can only read the code, and the actions are pinned to a commit, not a tag that could be moved. CI only reports: it doesn't deploy, and with pushes straight to `main` it can't block one. Deploy only commits with a green check.

**For now CI runs only when the backend changes.** Push and pull request runs have a `paths` filter: `backend/**` and the workflow file itself. The jobs check only the backend, and while the work is on the storefront, every push would re-run several minutes of unchanged tests just to show a green tick that says nothing. Minutes aren't the reason: the repository is public, and GitHub-hosted runners are free for public repositories. The weekly audit and the manual "Run workflow" button are unaffected. Two things to know while the filter is on. A frontend-only commit gets no check at all, so "deploy only a green commit" means: its backend is the same as the last commit that has a green check. And a required check on pull requests would wait forever on a frontend-only PR, so don't add one with the filter in place. Remove the filter (the TODO in `ci.yml`) when the frontend gets its own CI job.

**A security linter runs on every push: Ruff with only its `S` rules** (`backend/ruff.toml`), Ruff's version of Bandit's checks: SQL built from strings, `mark_safe`, `eval`/`pickle`, `subprocess`, weak hashes, `random` where `secrets` belongs, hardcoded secrets, requests without a timeout. Ruff rather than Bandit: the same checks, faster, and the same tool can later lint style too. The first run (December 2026) found nothing to fix in the app code. Its findings were all false positives, each decided once: tests may `assert` and use made-up passwords and tokens (`S101`, `S105`–`S107` off in test folders only, every other rule still applies there), and five lines carry `# noqa: <rule>` with the reason next to it (two header names and the guest token's signing salt, which aren't secrets; a `subprocess` call and a fake SQL string in tests). A new finding is fixed, or marked the same way with its reason. Pinned `~=0.17.7`: Ruff is pre-1.0, so a new minor version can add rules and is a deliberate upgrade.

**Later, not now.** Dependabot (or Renovate) on GitHub to open a pull request when a pinned package has a security release, and to update the pinned actions. Django 6.1 is not a long-term support release: move to 6.2 LTS when it comes out (April 2027 if Django keeps its schedule) for about three years of security fixes without minor upgrades.

---

## Frontend

**Two frontends: the shop in Next.js, the staff dashboard in React with Vite.** The shop needs search engines and link previews (Facebook, Instagram, WhatsApp, Viber) to see products, and those previews never run JavaScript, so its public pages are rendered on the server. Google can run JavaScript, but later and less reliably than it reads HTML, and a new shop needs every page indexed. The dashboard sits behind a login and needs no SEO, so it's a plain single-page app, built with what's quickest. Separate apps also mean a dashboard change can't break the shop's build. (`frontend/storefront`, later `frontend/dashboard`.)

**Public pages are rendered on the server; personal pages run in the browser.** Home, categories, product pages and search are server components that ask Django directly (no CORS, no cookies) and are cached with `revalidate`: a request after the interval gets the cached page and triggers a rebuild in the background, and if Django is down then, the last good page stays. Cart, checkout, login and account run in the browser and call the API with its httpOnly cookies and the CSRF token, exactly as the backend was built for, so the Next server never handles a login (see "Cookies are host-only by default").

**API types are generated from the backend's OpenAPI schema.** `openapi.yaml` (written by `manage.py spectacular`) → `openapi-typescript` → `src/lib/api/schema.d.ts`, used by `openapi-fetch`. After an API change both are regenerated and committed, and TypeScript shows every place in the shop that no longer matches. The types are only as current as the last regeneration.

**Prices stay decimal strings.** The API sends `"1990.00"`, because floats can't hold money exactly. The shop only formats them for display (`Intl.NumberFormat("sr-RS")`); totals always come from the backend.

**Plain CSS with CSS Modules, not Tailwind.** It's what the developer knows and reviews best, it's built into Next and works with server components (unlike CSS-in-JS). Consistency comes from design variables (colours, type and radii in `theme.css`, spacing in `globals.css`), which every component uses instead of one-off values. Components use role names (`--color-accent`, `--color-muted`), never a raw colour, so a new palette is one file.

**ESLint 9, not the template's 10.** `create-next-app` installs ESLint 10, but three plugins in Next's config (import, jsx-a11y, react) declare support only up to 9: it worked, but outside their declared support and with a warning on every install. Next's config accepts 9. Move to 10 when the plugins declare it.

**Node 22, set in `package.json` `engines`,** which Vercel reads to pick the version. `create-next-app` ran with Next's telemetry off; turn it off on a machine with `npx next telemetry disable`.

**One shop's identity lives in two files.** `src/config/shop.ts` holds the name, wording, contact and company details, and `src/app/theme.css` the colours, font sizes and spacing. Components read from those and never hardcode a shop's details, so a new client means editing two files, not hunting through components. Navigation comes from the API's category tree, never from hardcoded links. If the API can't be reached, the header and footer render without category links instead of failing every page.

**The starter brand is invented, checked, and replaced before launch.** "Odsjaj" was chosen after "Ćilibar" (a live webshop, cilibar.rs) and "Jantar" (an existing amber cosmetics line) turned out to be taken; showing prospects a shop under someone else's name would look like copying them. The company's PIB and registration number deliberately fail their check digits, so they can't belong to a real company, and there's no street address. The law requires the seller's real details on a live webshop, so the client's details replace these in `shop.ts` before launch, and the contact email must be on a domain the client owns.

**The starter look: white, blossom pink and one sans-serif.** White page, blossom pink (`#F7DDE1`) for buttons and panels, rose for large type and decoration only (2.5:1 on white, too pale for small text), berry (`#A3364F`, 6.6:1) where small text needs colour, near-black ink. One family, Manrope, a variable font served from our own domain through `next/font`. Plum (`#2B1B24`) for the footer and the veil over the hero video. A first amber, chalk and Bricolage Grotesque look was dropped after review in favour of this softer one, closer to what skincare buyers expect. The landing page and product design are still to be designed.

**The glint is the shop's one signature motion.** "Odsjaj" means a glint of light, so a band of light passes over a surface once: the footer wordmark when it scrolls into view, later photos on hover. It's one class in `globals.css`, plays once rather than looping, and is switched off for visitors who ask for reduced motion. Other motion only answers what the visitor does.

**Photos are resized by Cloudinary, not by Next.** `next/image` uses a custom loader (`src/lib/cloudinary-loader.ts`) that turns a photo's public_id into a Cloudinary URL at the width the browser asks for (`c_limit,w_…,f_auto,q_auto`). Next still writes the `srcset`, lazy loading and the reserved space that stops the page from jumping; Cloudinary does the resizing and format choice, so the Next server (and Vercel's paid image quota) never processes photos.

**The header is transparent over a full-screen hero, solid everywhere else.** On a page with an element marked `data-under-header` (the home page's hero), the header starts transparent with white text, and turns solid white with blur as soon as the page scrolls. Pages without a hero get the solid header from the start, so the header's text never depends on what's behind it. The only JavaScript is a passive scroll listener in a small client wrapper; the header's content is still rendered on the server.

**The hero video: Cloudinary, a poster first, and played by script.** The clip is uploaded once at full quality (`site/` folder, apart from product photos) and delivered with `f_auto,q_auto`: about 2 MB at 1920 wide, and a 9:16 crop at 720 wide for phones (about 0.7 MB). A still frame from the same clip shows first, so the screen is never empty, and fades out once the video plays. The video has no `autoplay` attribute: a script starts it, muted, unless the visitor asks for reduced motion, so those visitors get the still frame and never download the video. A pause button appears once it plays (WCAG 2.2.2: moving content longer than five seconds must be stoppable). The clip is set in `shop.ts` (`hero.video`, a Cloudinary public_id), so the next client's video is a config change. The starter clips are from Mixkit (free licence for commercial use, no attribution), each the first seconds played forward then backward, so the loop has no jump.

**No newsletter form until there's a backend for it.** The preview had one, but a form that pretends to subscribe someone is a fake feature. A newsletter needs a model, an endpoint and a confirmation email (consent under the data protection law), added as its own step if a client wants it.

**The mobile menu is a native `<dialog>`.** `showModal()` gives what's easy to get wrong by hand: focus moves into the menu and stays there, Escape closes it, the page behind can't be reached, and on close focus returns to the button. Only that menu is a client component; the header and footer are server components, so their links are in the HTML before any JavaScript runs.

**Sorting and filters live in the address.** A product listing reads everything from its URL (`?na-stanju=1&od=2000&sort=cena-rastuce&page=2`), so a filtered page can be shared, bookmarked and reached with the back button, and the page stays a server component that fetches from Django. The parameters are Serbian and the shop's own, not Django's: each one is read and checked in the storefront (`lib/sorting.ts`, `lib/filters.ts`) and turned into Django's names, so nothing from the address reaches the API as it is, and an odd value is ignored instead of breaking the page. The form is a plain GET form, so it works without JavaScript; with it, boxes and the sort apply at once, the price boxes on "Primeni", and empty fields and the default sort are left out of the address. Changing a filter starts again at page 1; page links keep the filters.

**Missing pages: a real 404 for an unknown slug, a soft 404 for a bad page number.** A listing page with a `loading.tsx` (its skeleton) starts the response the moment the skeleton shows, and the HTTP status goes out with the first byte, as 200. A `notFound()` in the page comes after that: Next.js still shows the not-found page and adds a `noindex` tag, but the status stays 200, a "soft 404" to crawlers, uptime checks and link checkers. So each `[slug]` folder has a `layout.tsx` that looks the category or collection up and calls `notFound()` there: layouts render before the skeleton, so an unknown slug (a deleted category's old link, the common real case) gets a real 404. `getCategory`/`getCollection` are wrapped in `cache()`, so the page reuses the answer and Django gets one request. The cost: the skeleton waits for that one lookup (links on screen prefetch it, so usually it's already done). Bad page numbers (`?page=abc`, a page past the end) stay soft 404s with `noindex`: a layout can't read the query string, and those addresses only come from someone editing the URL. Checking slugs in Proxy (middleware) would cover them too, but it would mean an extra request to Django on every page view, which the Next.js docs advise against.

---

**The cart lives in the browser, and the guest token in `localStorage`.** Pages are rendered on the Next server, but the cart is loaded by the browser (`lib/api/browser.ts`, calling Django directly through CORS). It's different for every visitor, so rendering it on the server would make every page dynamic, all to show one number. The Next server also never sees the login cookies, which belong to the API's host. `CartProvider` sits in the root layout, which stays mounted while the visitor moves between pages, so the cart is loaded once per visit. A visitor without a token sends no request at all. The guest token goes in `localStorage`, not a cookie: a cookie the Next server could read would again make every page dynamic. The cost is that a script injected into the page could read the token, but it only opens a cart, never an account or an address (see "Guest cart tokens and guest order links stay as they are"). When the API answers a guest's request with `token: null` (the cart was ordered or cleaned up), the stored token is deleted. If the API can't be reached, it's kept for the next visit, and the header shows no count instead of an error.

**Logged-in requests are handled in one place, the browser API client.** `shopFetch` in `lib/api/browser.ts` sends every request with `credentials: "include"` (the shop and the API are different origins, and the browser sends the login cookies to another origin only when asked). It adds `X-CSRFToken` to every POST, PATCH and DELETE: the token is fetched once from `/api/auth/csrf/` and kept in memory, and if the API ever answers "CSRF Failed" the client fetches a new one and tries once more. Guests send it too: it's one request per visit, and it means no page has to know whether CSRF applies. On a 401 it refreshes the login and sends the request again, once. Requests that get a 401 together share one refresh, since separate ones would send the same refresh token and rotation lets only one win. The request goes again even when the refresh failed, because that usually means another tab refreshed first (see "A failed refresh does not clear the cookies"). Login, register, Google login and the token endpoints are left out: their 401 means a wrong password or a dead token, not an expired login. If the repeat is refused too, the login is really gone (password changed elsewhere, or 14 days passed): the client calls logout, which clears both cookies whatever state they're in, because a revoked access cookie would otherwise turn even guest requests like the cart into 401s until it expired. Then it tells the account and the cart through a window event.

**A `localStorage` hint says whether this browser is logged in.** The login cookies are httpOnly, so JavaScript can't see them. Without a hint, every visit would have to ask `GET /api/auth/me/`, and for guests, most visitors, the answer is always a 401. So `AccountProvider` asks only when the hint is set, and the cart loads by the login cookie only then. The hint holds no secret and opens nothing: if it's out of date it costs one 401, and it's cleared.

**After login the customer goes back where they were, but only to a page of ours.** The login link carries the page in `?posle=`, and after login or registration the shop goes there with `router.replace` (Back doesn't return to the login form). Anyone can send a link to our login page with any `?posle=`, so an outside address would let a phishing page borrow our real login: the visitor logs in for real and lands on the attacker's copy ("open redirect"). `nextPath()` in `lib/account.ts` accepts only a path on this site: it must start with `/`, and not with `//` or `/\`, which browsers read as another site. Anything else, or no `?posle=` at all, goes to the account page. Only the path is kept, never what's after `#`, so the order page's token can't end up in a `?posle=` address and from there in server logs.

**The legal and help pages are content in `config/legal.ts`, not code.** Dostava i plaćanje, Povraćaj i reklamacije, Uslovi kupovine and Privatnost are what Serbian law asks a webshop to tell its customers, and their wording belongs to each client (and their lawyer), like `shop.ts`. One route, `app/[legal]`, renders them; `dynamicParams = false` makes any other address at that level a 404, and the footer builds its links from the same list, so links and pages can't drift apart. The shipping prices on "Dostava i plaćanje" come from the API (`SHIPPING_METHODS` in the text), not from the text, so the page never shows a price the admin has since changed; the pages are rebuilt at most every minute for that. The texts shipped with the project are a draft written from the law, to be checked by the client's lawyer or accountant before launch.

**The storefront's CSP is fixed, with inline scripts allowed.** Set for every page in `next.config.ts`, with `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` and `Strict-Transport-Security` (two years; not `includeSubDomains` or `preload`, which commit the client's whole domain and are theirs to decide). `X-Powered-By` is off, so responses don't name the framework. The browser may load from the shop itself, this shop's own Cloudinary folder (photos, the hero video) and connect to our API; nothing else. It also forbids other sites from framing the shop (`frame-ancestors 'none'`) and forms from posting elsewhere. The trade-off: Next.js puts small inline scripts in every page, and the strict alternative, a random nonce per request, would force every page to render per request and give up the pre-built, cached ones. So `script-src` allows `'unsafe-inline'`: the CSP doesn't stop an inline script that's already in the page, but it stops scripts from other sites and data sent anywhere but our API (tested: both refused). React escaping what it renders is the first line against injection; this is the second. `'unsafe-eval'` only in development (React's dev build needs it). `upgrade-insecure-requests` only in production; it turns `http://` requests into `https://`, so a production build run locally (`next start`) can't reach an API on plain `http://localhost`. Google login adds exactly the addresses Google documents for its Identity Services (`https://accounts.google.com/gsi/` in `script-src`, `style-src`, `frame-src` and `connect-src`); its script loads only on the login and registration pages, and the Privacy page says that Google sees the visitor's IP address there.

**Deleting an account always takes a deliberate click.** On `/nalog`, "Obriši nalog" only opens the confirmation; the account goes with the password and a second button. For an account without a password (Google), the emailed link opens `/nalog/brisanje`, which deletes nothing until "Trajno obriši nalog" is clicked: opening a link shouldn't do something irreversible, and some email security scanners open every link in a message. The page tells the customer what stays (orders, for the accounts) and what goes.

**Open tabs keep each other up to date.** When the cart changes (add, quantity, remove, merge at login) or someone logs in or out, the tab tells the shop's other open tabs through a `BroadcastChannel` (`lib/tabs.ts`), and they load the cart or the user again from the API. The message only says what changed, never the data, so the API stays the only source of truth, and a tab asks the API only when something really changed (no polling). Without it, a second tab could show an old cart, or checkout could show totals for a cart that has since changed; checkout's own price check would still refuse a wrong total, but the customer shouldn't get that far.

**Every page has a link preview picture.** `app/opengraph-image.tsx` makes the shop's picture (plum, the rose light, the drop and the tagline) at build time; it's used wherever a page has none of its own. Products use their photo, categories theirs when the admin gave one. A page that sets its own `openGraph` replaces the layout's whole object, so it repeats `siteName` and `locale`.

**The staff panel is a separate Vite app, not part of the storefront.** `frontend/dashboard` is a single-page app (Vite, React, TypeScript): one `index.html` and its JS, served as static files. The panel sits behind a login, so it needs nothing Next.js is for (search engines, server rendering, cached pages), and keeping it apart means the shop's bundle carries no staff code and a panel change can't break the shop. The trade-off is a blank page until the JS loads, which staff who log in once a day won't mind. It talks to the API exactly like the shop's browser code: httpOnly login cookies with `credentials: "include"`, the CSRF token, one silent refresh (`src/lib/api/client.ts`), so its address has to be in `FRONTEND_ORIGINS`. It shows only what the user's permissions allow (`/api/staff/me/`), but that is for convenience; the API checks every permission again. TypeScript stays on 5, like the shop: `openapi-typescript` doesn't support TypeScript 7 yet.

**The panel tells "not logged in", "not staff" and "API down" apart.** When it opens, it asks `GET /api/staff/me/` once (`src/auth/StaffProvider.tsx`), and each answer gets its own screen: 200 is a staff member; 401 sends them to `/prijava`; 403 means someone is logged in as a customer, and they get "Ovaj nalog nema pristup panelu" with a logout button instead of a login form they're already past; no answer or a 5xx shows "Server trenutno ne odgovara" with a retry, so a stopped server doesn't look like a lost login. Every panel page, the 404 included, sits behind `RequireStaff`, so an outsider can't learn which addresses exist. The login page sends them back to the page they asked for (`?posle=`) only if it's a path on the panel itself, the same rule as the shop's ("After login the customer goes back where they were"). Staff log in with a password only: no Google button, which keeps Google's script out of the panel.

**The panel's menu and routes come from one list, each section with its permission.** `src/layout/menu.ts` names every section's address, label and the permission its list endpoint needs (`orders.view_order`, `catalog.view_product`…). The menu shows only the sections `can()` allows, and `App.tsx` builds the routes from the same list, each wrapped in `RequirePermission`, so a typed address without the permission gets "Nemate pristup ovoj stranici" instead of a page of failed requests. One list means a section can't be in the menu with one permission and behind another. Hiding is for convenience only: the API checks every request again.

**The panel looks quieter than the shop.** It's a tool people use for hours, so neutral greys and white carry it, with structure from lines and spacing instead of colour, and one deep wine accent (`--color-accent`) only on what can be clicked or is selected; the shop's pinks would tire the eye and compete with order statuses. It keeps the shop's typeface, Manrope, bundled with the panel (`@fontsource-variable/manrope`), so it contacts no font service. All numbers use tabular figures, so prices and quantities line up in columns. Its variables live in `src/styles/theme.css`, like the shop's `theme.css`, but the two files are separate: the panel doesn't change when a client changes the shop's colours.

**Order counts come from one summary endpoint.** `GET /api/staff/orders/summary/` returns how many orders are in each status and how many still need a fiscal receipt, from a single query (a filtered `COUNT` per number). The panel's tabs show these; asking the list endpoint once per tab only to read its `count` would be seven requests and seven queries for seven numbers. The counts are over all orders, not the list's current search or dates, so a tab's number doesn't jump while someone types. "Missing receipt" is one condition (`MISSING_RECEIPT` in `orders/staff_views.py`) shared by the summary and the list's `?missing_receipt=true` filter, so the number on the tab always matches the list behind it. Reading it needs `view_order`, like the list.

**The panel loads data through TanStack Query.** Every list and page asks the API through it (`src/lib/api/query.ts`), so loading, errors and refreshing work the same everywhere instead of each page writing its own. Data younger than 10 seconds is shown without asking again; older data is shown at once and refreshed behind it. The order list and its counts also refresh every minute while the panel is open and whenever its tab comes back into focus, so new orders appear without reloading. A 4xx isn't retried (asking again won't grant a permission); a 5xx or a dropped connection is tried twice more before the page shows an error with "Pokušaj ponovo". At logout, and when the login is found gone, the whole cache is cleared, so the next person on that browser never sees the previous one's data.

**The order list's filters live in the address.** Tab, search, dates, "bez fiskalnog računa" and the page are read from and written to `?status=…&pretraga=…&od=…&do=…&bez_racuna=1&strana=…` (`src/orders/filters.ts`), so a refresh, the back button and a link sent to a colleague all show the same list. Anything unknown in the address is ignored. Changing a filter goes back to page 1; a page past the end (an old link) offers the first page instead of an error. The router runs without transitions (`<BrowserRouter useTransitions={false}>`): with them, the address updates a moment later, and an input that shows the address's value (a checkbox, a date) would jump back in between. The panel uses no Suspense, which is what transitions are for.

**Amounts always show two decimals.** `formatMoney` states it, as the shop's `formatPrice` does, because browsers' currency data says the dinar has none ("3.040 RSD") while Node's says two. In the panel's columns the same number of decimals keeps amounts aligned. Dates and amounts use `sr-Latn-RS`; plain `sr-RS` gives Cyrillic month names.

**Order and payment statuses have separate enums in the API schema.** `Order.payment_status` (unpaid/paid/refunded) and `Payment.status` (pending/succeeded/failed/…) are both "payment status" by field name, and drf-spectacular merged them: `Payment.status` was typed with the order's three values, so TypeScript would have rejected "succeeded". `ENUM_NAME_OVERRIDES` in `SPECTACULAR_SETTINGS` names both (`PaymentStatusEnum`, `PaymentRecordStatusEnum`); `orders/tests/test_schema.py` checks each enum against its model, so a new collision fails a test instead of passing silently.

**The order page is read-only, with codes turned into Serbian in one place.** `src/orders/details.ts` holds every text for codes the API sends (payment methods, shipment and payment-record statuses, courier, history events); an unknown code is shown as it is, so a value added in the backend later still appears. The history is newest first. The placement event's note is left out (it repeats the title), and a shipment's courier code gets its name. The list passes its filters to the order page in the router's state, so "← Porudžbine" returns to the same view; opened from a link, it returns to the plain list. Thumbnails come from Cloudinary by the item's public id and need `VITE_CLOUDINARY_CLOUD_NAME`; without it the page works with a grey square.

**Order buttons: the API says what's possible, the role says who may.** `allowed_actions` lists what the order's state allows, for anyone; the panel shows a button only if the staff member also has its permission (`src/orders/actions.ts`, the same permissions the API checks). Hiding a button is convenience, not protection: every action is checked again on the server. Each button opens a native `<dialog>` that says what will happen (an email to the customer, cash on delivery, stock going back) before it happens; the browser keeps focus inside it, closes it on Esc and returns focus to the button. Cancel and return are red and can't be undone; cancel needs a reason, which stays internal. The API answers an action with the whole updated order, which goes straight into the page's cache, so there's no second request; the list and the tab counts are marked stale. A 409 means someone changed the order first: the dialog closes, the page says so and loads the order again, so the buttons match what it is now. The confirm button is disabled while the request runs, and Esc can't close the dialog then, so an action can't be sent twice by accident. The tracking number is required while every shipping method is the manual courier.

**Texts the backend writes for staff are in Serbian.** Order history notes ("Porudžbina je primljena.", "Fiskalni račun: X (ranije Y)", "Izmenjeno: telefon, adresa za dostavu") and stock movement notes ("Početno stanje", "Porudžbina SR-… je otkazana") are read by the shop's staff in the panel, so they're written in their language, like the customer emails. Rows saved before the change keep their English text; nothing is rewritten. Error messages from the API stay in English: they're for developers, and the panel shows its own Serbian text for each error code. A shipment's note keeps the courier's code ("manual: …"), which the panel turns into a name.

**Internal notes go on the order's history.** Staff who manage orders can add one at any status, from a form above the history; customers never see it. Staff notes and the backend's own notes share one event type, so the history titles both "Napomena". If saving fails, the text stays in the box to try again.

**Changing an order's details sends the whole form.** "Izmeni" on the customer panel opens one form with the phone, the addresses and the customer's note, filled in. The panel sends every field and the API keeps and writes into the history only what differs ("Izmenjeno: telefon, adresa za dostavu"), so the panel never has to work out the difference itself. Allowed only before packing (`edit` in `allowed_actions`); if someone packs the order while the form is open, the API answers 409 and the page says so. A field the API refuses is outlined in red, read from the 400's field names. Changing what was bought (items, quantities) is not supported: it would touch stock, the discount, totals, the cash-on-delivery amount and the confirmation email, and is done today by cancelling and ordering again.

**One dialog component for every form over the page.** `src/components/Modal.tsx` wraps the browser's `<dialog>` (focus kept inside, Esc closes, focus returns to the opening button, Esc blocked while a request runs) and its styles carry the form layout, so the action dialogs and the edit form look and behave the same.

**The packing slip is a print view, not a generated PDF.** `/porudzbine/SR-…/stampa` shows the sheet (what to pack with a box to tick, where it goes, the shipping method, the customer's note) and "Štampaj" opens the browser's print dialog, where "Save as PDF" also works. It uses the order the page already loads, so the backend didn't change and there's no PDF library to keep up to date. Its only amount is what the courier collects ("Naplatiti"); prices are on the fiscal receipt in the box. A quantity above one is printed larger, since it's the line most easily missed. When printing, the panel hides its menu and top bar (any page prints as just its content) and `@page` sets A4 with 12 mm margins; the browser may still add its own header and footer if the person leaves that on in the print dialog. Printing several orders at once is left for later.

**The panel's numbers are "order value", counted when the order is placed.** `GET /api/staff/orders/stats/` gives the number and the value (sum of grand totals, VAT and delivery included) of orders for today, the last 7 days (today and the 6 days before) and this month, plus the last 30 days one by one, oldest first, with days without orders as zeros so a chart always gets 30 points. Cancelled and returned orders don't count. It's labelled "Vrednost porudžbina", not income: a pending order counts even though nothing is paid, and refunds and courier fees aren't subtracted; real income is the accountant's book, not this. Days are the shop's days (`TIME_ZONE`, Europe/Belgrade): an order at 00:30 in Belgrade is 23:30 UTC the day before, and the database turns timestamps into Belgrade dates (`TruncDate` with the time zone) so it lands on the right day. It also gives the cash still with the couriers: cash-on-delivery orders that are shipped or delivered and not yet marked paid. Two queries whatever the number of orders. The work is in `orders/stats.py` and takes `now` as a parameter, so tests choose the moment (just after midnight, the start of a month) without a library that fakes the clock. Anyone who can view orders can see it.

**The panel's home page shows what to do and how the shop is doing, block by block by permission.** Početna has the order value (today, last 7 days, this month), the cash with couriers, a "Na redu" list (new, to pack, to ship, missing a fiscal receipt; each row opens the order list already filtered), a 30-day chart, and the variants running low. The order blocks appear, and ask the API, only for someone with `orders.view_order`; the stock list only with `catalog.view_inventory`. So the Katalog role sees just the stock list and never sends an order request. A role with neither sees the list of its sections, as before. Each block loads, shows its skeleton and fails on its own: a broken stats endpoint shows "Pokušaj ponovo" in its block while the rest of the page works. After an order action the stats are refreshed together with the list and the tab counts.

**The chart is plain HTML and CSS, not a chart library.** One series (order value per day) in one colour, so no legend; columns at most 24 px wide with rounded tops, hairline gridlines at round values ("10 hilj."). Each column is a list item labelled for screen readers ("petak, 18. decembar: 3.440,00 RSD, 1 porudžbina"); hovering or focusing it shows a tooltip, and the chart is one Tab stop with the arrow keys moving between days. "Prikaži kao tabelu" shows the same 30 days as a table, so no number is reachable only by hovering. About 175 lines we can read in full, and no dependency to keep updated; if the panel later needs zooming or many chart types, a library (Recharts or similar) would pay off.

**The product list works like the order list.** `/proizvodi` keeps its filters in the address (`?status=active&pretraga=serum&kategorija=…&zalihe=rasprodato&redosled=cena&strana=2`): tabs per status, search by name or a variant's SKU, a category dropdown, stock (all, in stock, sold out), and sorting by date, name, price or stock. Sold out is its own choice because finding what ran out is the common need, and the API already filters for it (`in_stock=false`). The price is a range when variants cost differently, and only active variants count. Subcategories are named with their parent in the dropdown ("Nega lica › Serumi"), so two with the same name can be told apart. The two lists share their page styles (`src/components/ListPage.module.css`) but each has its own filters file: their fields differ, and two short files read more easily than one generic helper.

**The product page shows three stock numbers and changes stock only through logged actions.** Each variant shows "Na polici" (physically in the warehouse), "Rezervisano" (promised to orders not yet shipped) and "Dostupno" (shelf minus reserved: what the shop can still sell, marked "malo" at or under the reorder threshold). Staff with `catalog.change_inventory` (Magacin, Administrator) get "Prijem robe" (add what arrived) and "Popis" (set the shelf to what was counted, never below what's reserved); with `catalog.view_stockmovement` they get "Istorija", every change with who made it and the note. Katalog and Podrška see the numbers without the buttons. Stock is never typed into a variant's form: the two actions lock the row (`select_for_update` inside `transaction.atomic`), so two people receiving at once are both counted, and each change is written to the history in the same transaction. The answer (the updated variant) goes straight into the page's data; if a count is refused because more got reserved meanwhile, the product reloads, so the dialog shows the current numbers.

Known gap, left on purpose: "Popis" sets an absolute number. If an order ships between someone counting the shelf and pressing Save, the saved count is one too high. The fix is for the panel to send the number it showed and for the backend to refuse (409) if it has changed since. Not done yet: counts are rare, done by one person, and the dialog shows the current number right before saving. Add it if the shop grows to several people working the warehouse at once.

**A product is edited on its own page, and saving sends only what changed.** `/proizvodi/:id/izmena` (for `catalog.change_product`: Katalog and Administrator; the route checks it too, not only the button) edits the product's own fields: name, description, attributes, search-engine title and description, status, category and address. Variants, stock and photos stay on the product page with their own actions. The form (`ProductForm`) is shared with the new-product page that comes next. It compares the values against those it opened with and sends only the differences in the PATCH. So if someone else changed the description while I was fixing the name, their description isn't overwritten with the old text my form was showing. Two people changing the same field still means the last save wins; that's acceptable for a shop with a few staff.

Changing a product's address (slug) breaks every link to the old one (Google, shared links, emails), because the storefront has no redirects. The form says so as soon as the address is changed. The panel allows only lowercase letters, digits and hyphens (the API also allows capitals and `_`), and the API refuses an address another product has. If renamed products become common, keep old slugs in a table and redirect them in the storefront.

The panel uses the plain `<BrowserRouter>`, so react-router's `useBlocker` (which needs a data router) isn't available. With unsaved changes, closing the tab or reloading asks first (`beforeunload`), but clicking a link inside the panel doesn't. Switching to `createBrowserRouter` would allow it.

**Starting stock needs the stock permission, and the low-stock limit has its own action.** A new variant (or a new product's variants) can start with stock, recorded as "Prijem robe" with the note "Početno stanje". Until now the API only checked the permission to add variants, so Katalog, which deliberately can't change stock, could put goods on the shelf just by creating a variant. Now a starting stock above 0 also needs `catalog.change_inventory`; without it the API answers 400 on `stock`. The panel shows the field only to roles that have the permission, but the API's check is what counts, since anyone can call the API directly.

The limit for "running out" (`Inventory.low_stock_threshold`, default 5) is changed with `POST /api/staff/variants/{id}/threshold/`, not as part of editing a variant. Deciding when to reorder is warehouse work: Magacin has `change_inventory` but can't edit variants, and Katalog edits variants but shouldn't touch stock settings. So the action needs `change_inventory`, like Prijem robe and Popis. It saves with `save(update_fields=[...])`, which writes only that column, so a sale or delivery saved at the same moment keeps its quantity; it doesn't read and then write a number, so it needs no row lock. It isn't written to the stock history, because no quantity changes. 0 means "warn only when sold out".

Variants are added and edited in a dialog on the product page (Katalog and Administrator). Like the product form, editing sends only the fields that changed. The panel checks that the original price is higher than the price before sending; the API checks it too, and is the only one to check whether a variant is the last active one of an active product, because only it knows the current state. Changing a SKU is safe for past orders: each order line keeps its own copy.

**A new product is made with its variants in one request, and starts as a draft.** `/proizvodi/novi` (for `catalog.add_product`: Katalog and Administrator; the route checks it too) uses the same `ProductForm` as editing, plus a "Varijante" section with at least one variant. `POST /api/staff/products/` creates the product and all its variants in one transaction, so a refused variant never leaves a half-made product behind. The status starts at "Nacrt": a product without photos or a description shouldn't appear in the shop the moment it's saved. The address is filled in from the name as it's typed ("Noćni serum 0,3%" becomes `nocni-serum-0-3`; đ becomes dj, other accents are dropped) until someone edits it by hand; after that the form leaves it alone. The API still checks that it's free.

The API reports a variant's errors on that variant: `{"variants": {"1": {"sku": [...]}}}`, keyed by the variant's place in the list and listing only the variants with problems. This is the shape DRF 3.18 itself uses for errors inside a list, so our own checks (a SKU another product has, the same SKU twice, starting stock without the permission) give the same shape as DRF's field checks (a price that's not a number). The panel marks the field on the right variant. Because the errors point at places in the list, removing a variant clears them: after the removal, "variant 2" would be a different one. The panel also catches the same SKU twice in the form before sending.

**Photos are managed on the product page, uploaded straight from the browser to Cloudinary.** For each file the panel gets a signature from our API, sends the file to Cloudinary with it, then attaches the returned `public_id` to the product. Files never pass through our server, and the API secret never leaves it. The signature fixes the folder and the formats (jpg, png, webp), and Cloudinary checks the real content. The panel checks type and size (10 MB, Cloudinary's free-plan limit) first, only so mistakes get a clear Serbian message. Several files upload one after another, in the order picked, which becomes their order in the gallery. Uploading in parallel would be faster, but they'd land in whatever order they finished. A file that fails says why on its own tile, and the rest carry on. Files beyond the 10-photo limit are left out, with a note. Katalog and Administrator manage photos; others see them.

Photos are reordered with "‹ ›" buttons and "Postavi kao glavnu", not drag and drop. They work with a keyboard and on a phone and need no library; drag and drop can be added later. The first photo is the main one (lists, Google, sharing). Reorder sends the whole list, so if someone added or deleted a photo meanwhile, the API refuses it (400). The panel then reloads the gallery and asks to try again, instead of saving an order based on a list that's out of date. A photo can be tied to one variant; the storefront shows it when a customer picks that variant. Deleting asks first, because the API also deletes the file from Cloudinary (after the database commit).

Known gap: if the upload to Cloudinary succeeds but attaching fails (the tab closes, the connection drops), the file stays in Cloudinary with no row pointing to it. The panel can't delete it, because that needs the API secret. It costs a little storage and breaks nothing. If it becomes a real problem, add a management command that lists the `products/` folder and deletes files that no `ProductImage` uses.

When the panel gets a CSP (at deployment), `connect-src` must allow `https://api.cloudinary.com` for uploads, and `img-src` must allow `https://res.cloudinary.com`.

The schema uses one type for requests and responses (drf-spectacular's `COMPONENT_SPLIT_REQUEST` is off), so the generated type for attaching a photo lists `id` and `created_at`, which the server sets, as required. The panel casts that one request body. Turning the setting on would fix this everywhere, but it renames types in both frontends, so it's a separate change.

The browser test intercepts every request to `api.cloudinary.com`, and the test server runs with a fake `CLOUDINARY_URL`. So no test file reaches the client's account, and a test that deletes a photo can't delete a real file.

**The stock page lists one row per variant, from its own endpoint.** `/zalihe` shows stock per variant, because that's where stock is kept. It reads from its own endpoint, `GET /api/staff/stock/`, which needs `view_inventory`, the same as seeing stock on the product page. It answers in one query plus the count (search by SKU or product name, ordering by SKU, product name or available quantity, pages of 25).

What it lists: every active variant of draft and active products, so stock can be received before a product goes live. Archived products and inactive variants are left out; they can't be sold, and they're still reachable from the product page. The "Pri kraju" and "Rasprodato" tabs count only variants of active products, the same rule as the home page's low-stock list, so the two always show the same numbers. "Pri kraju" means available ≤ the variant's own low-stock limit, "Rasprodato" means available ≤ 0.

The default order is by SKU; on the two level tabs it's emptiest first, since those tabs are for deciding what to order. The filters live in the address (`nivo`, `pretraga`, `redosled`, `strana`), so a filtered list can be bookmarked or linked, and the home page links straight to `/zalihe?nivo=malo`.

The receive, count, limit and history dialogs are the product page's own, not copies, so the stock rules (one movement per change, a reason for every count) stay in one place. All stock queries share the cache key prefix `["stock"]`, and every stock change invalidates that prefix, so the home list, this page and the product page refresh together.

On phones the table becomes one card per row. The product page's card layout places cells by position (`nth-child`), which put this page's buttons over "Dostupno", since this table has its own column order. This page places its cells by `data-label` and a class on the actions cell instead.

**Categories are managed as a tree on one page; order is set per level, in one request.** `/kategorije` shows each subcategory under its parent, at any depth, as nested lists, so screen readers hear the hierarchy too. Katalog and Administrator add, edit, move and delete; others only see it. Adding and editing are a dialog, since a category has only a few fields. The order is the shop's menu order (and decides which six top-level categories get a tile on the home page). It's changed with ↑↓, which send the whole level's new order to `POST /api/staff/categories/reorder/`. The API checks that every category of that level is there exactly once, then writes 0, 1, 2… in one transaction. Moving by swapping two `sort_order` values with two PATCH requests would have done nothing for equal values (the dev data had several), and a failed second request would leave half a swap. The alternative, a number field in the form, makes staff think in numbers. A new category, or one moved under another parent, goes last at its level.

The dialog leaves the category itself and its subcategories out of the parent choices, so it never offers a move the API would refuse (the API still checks). A picked picture is uploaded to Cloudinary only on "Sačuvaj", so closing the dialog doesn't leave an unused file there; if saving then fails, trying again reuses the uploaded file. Picking a picture needs the photo upload permission (`add_productimage`), since it uses the same signature. A category with products or subcategories can't be deleted: instead of a disabled button, the delete dialog says what to move first and links to its products. The API refuses it too, so a product never silently loses its category.

**Collections have a list for their order and a page each for their products.** `/kolekcije` lists them in the shop's order, which decides the home page: it shows the first three active collections marked "Na početnoj". The list says which ones really make it there; a marked one that doesn't fit, or is hidden, says so instead of looking like it's on the home page. Order is changed with ↑↓ through `POST /api/staff/collections/reorder/`, all collections in one request and one transaction, for the same reasons as categories. A new collection is active and off the home page by default, goes last, and opens its own page, since adding products is the next step.

`/kolekcije/:id` shows the collection's products in order, with their status: the shop shows only active products, so a draft in a collection is marked "Ne vidi se u prodavnici" rather than silently missing. Products are added from a search (the product list's own), moved and removed one action at a time, and each action sends the whole list in order to `POST {id}/products/`, which replaces it in one transaction. If two people change the same collection's products at the same moment, the later save wins; for a shop with a few staff that's acceptable, and simpler than tracking versions. Deleting a collection keeps its products. Only Katalog and Administrator can see collections at all; Magacin and Podrška don't have `view_collection`.

The staff collection list had no reliable order before this: `Meta.ordering` is ignored once `annotate()` groups the rows (Django 3.1+), so the viewset now orders explicitly. The public list has no annotation, so its order was always right.

### Panel: discount codes

`/popusti` lists every code with a status worked out in the browser from the same rules checkout uses, in the same order: Isključen, Zakazan, Istekao, Iskorišćen, Važi. Only "Važi" works at checkout. The status isn't stored anywhere: it's derived from `is_active`, the dates, `times_used` and `usage_limit`, so it can't go stale.

The API sends two numbers that look alike but mean different things. `times_used` leaves out cancelled orders: it's what the usage limits count. `has_been_used` counts any use at all, cancelled orders included: that's what fixes the code, type and value and blocks deleting, because a cancelled order still shows the code and its discount. A code used only by cancelled orders therefore shows 0 uses and still can't be deleted. `has_been_used` is an `Exists` subquery, not a second `Count`: two counts over the same join could inflate each other.

Times in the form are `datetime-local` inputs, read in the browser's time zone and sent with the zone attached (`toISOString`). The form says which zone it used, so someone working abroad can see that the times are their own. A time sent without a zone would be read as the shop's time on the server ("Times are the shop's time" above), but the panel never sends one: a naive time is ambiguous in the hour that repeats each October.

Editing sends only the fields that changed, like the product form. "Predloži" makes an 8-character code from `crypto.getRandomValues`, with no 0/O or 1/I/L, so a code copied from a flyer can't be mistyped.

### Panel: shipping methods

`/dostava` is one page with a dialog, not a list and separate pages: a shop has two or three methods, and each has only a few fields. The list is in checkout's order, set with ↑↓ through `POST /api/staff/shipping-methods/reorder/` (the same pattern as categories and collections: every id once, one transaction, the whole list back).

There's still no delete. Old orders point at their method (`PROTECT`), so a method that's no longer offered is switched off; it keeps its place on the list. Because every order needs a method, the panel guards against stopping checkout by accident: switching off the last active method asks first, and when none is active the page says, in red, that customers can't order.

The courier choice comes from `GET .../couriers/` and shows only when there is more than one. Today there's only "manual", so staff don't see a dropdown of one. When a courier integration is added for a client, it's registered in `shipping/couriers.py` and the choice appears without a panel change.

The delivery time needs both numbers or neither, because checkout shows it only with both: a method with only "od 2" would look fine in the panel and show nothing to customers. The panel writes the time the way checkout does ("2–3 radna dana"), so staff see what customers see.

## Deployment notes

- Deploy only a commit with a green CI check (the repository's Actions tab).
- Install with `pip install --require-hashes -r requirements.txt` (never `requirements-dev.txt`). Run `pip-audit -r requirements.txt` before each deploy.
- Generate a new `SECRET_KEY` on the server (`python -c 'import secrets; print(secrets.token_urlsafe(50))'`); rotate with `SECRET_KEY_FALLBACKS` (see Production settings).
- Run `python manage.py check --deploy` with the server's environment before going live.
- Raise `SECURE_HSTS_SECONDS` to a year once HTTPS works.
- Set `SENTRY_DSN` (and `SENTRY_ENVIRONMENT`); pick the EU region on sentry.io, or self-host GlitchTip.
- Run `python manage.py createcachetable` (throttle counters).
- Serve the app with gunicorn behind nginx, never `runserver`: `gunicorn core.wsgi:application --bind 127.0.0.1:8000 --workers 3 --timeout 30`, as a systemd service that restarts it. Bound to 127.0.0.1, so only nginx can reach it. Workers: about 2 × CPU cores + 1, so 3 on a small VPS; each is its own process, which is why the throttle counts live in the database cache.
- The throttles must see the visitor's IP, not a proxy's. With Cloudflare in front of nginx: in nginx, `set_real_ip_from` for each of Cloudflare's published ranges (cloudflare.com/ips; they change now and then) and `real_ip_header CF-Connecting-IP;`, then `proxy_set_header X-Forwarded-For $remote_addr;` (replace the header, don't append to it), and `NUM_PROXIES=1`. Let ports 80/443 accept only Cloudflare's ranges (firewall): anyone who finds the server's own IP would otherwise skip Cloudflare and its protection. Without Cloudflare, the same `proxy_set_header` line and `NUM_PROXIES=1`. Check it once live: two requests from different networks must be counted separately.
- Set `BEHIND_HTTPS_PROXY=True` only if the proxy sets `X-Forwarded-Proto` itself (`proxy_set_header X-Forwarded-Proto $scheme;`). Behind Cloudflare, use its "Full (strict)" SSL mode: with plain http from Cloudflare to nginx, `$scheme` is `http` and every request is redirected in a loop.
- Serve static files (`collectstatic` into `STATIC_ROOT`) through the proxy or whitenoise.
- Order emails are still sent within the request (after commit). Move sending to a background task (Django's `django.tasks` with a worker).
- Set every variable from `backend/.env.example` on the server (not the development `.env`); leave out `DEBUG`, `COOKIE_SECURE` and `EMAIL_BACKEND`.
- Use a transactional email provider on the client's domain (Brevo, Postmark, Amazon SES…), not a personal Gmail: set `EMAIL_HOST`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD` and `DEFAULT_FROM_EMAIL`, no code change.
- Pick a new `ADMIN_URL`; the example one is in the public repository.
- Schedule `cleanup_carts` to run daily.
- The shop on Vercel: Root Directory `frontend/storefront`, `NEXT_PUBLIC_API_URL` set to the production API, `SITE_URL` to the shop's own address (`https://www.<client-domain>`; canonical tags are built from it). Use the client's subdomain (`www.`), not `*.vercel.app`: the login cookies are `SameSite=Lax`, and a `vercel.app` address is a different site from the API, so the browser wouldn't send them. The build fetches from the API (cached pages are first built then), so the API must be up when deploying the shop; if it isn't, the build fails and the previous deployment stays live. Vercel's free plan is for non-commercial use: a client's shop needs a paid plan.
- The panel: build `frontend/dashboard` (`npm run build`, the output is `dist/`) with `VITE_API_URL` set to the production API and `VITE_CLOUDINARY_CLOUD_NAME` to the client's cloud, and serve it from the client's subdomain (`admin.<client-domain>`), for the same cookie reason as the shop. Its address goes into `FRONTEND_ORIGINS` and `DASHBOARD_URL`. Every path has to serve `index.html` (a single-page app routes in the browser).
- One Cloudinary account per client, never shared between shops. Attaching an image only checks the `products/` folder, and deleting it deletes the file on Cloudinary, so in a shared account one shop's staff could attach and then delete another shop's images. Separate accounts also keep keys, billing and storage apart.