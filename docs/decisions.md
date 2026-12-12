## Products are archived, never deleted

The staff API has no `DELETE` for products, even for staff with the delete permission. Stock history and orders reference their variants, so removal means `status = archived`, which hides the product from the shop while keeping its history intact.

## Staff product search uses `Exists()` for SKUs

Searching variant SKUs through a join multiplies rows and inflates the annotated stock totals. A subquery leaves the totals untouched.

## Variants are deactivated, never deleted

Same reason as products: stock history and orders point at them. An active product's last active variant can't be deactivated; the product must be set to draft or archived first, so the shop never shows a product with nothing to buy.

## Stock and prices have separate permissions

Editing a variant (`change_productvariant`) doesn't allow changing its stock (`change_inventory`), so catalog staff and warehouse staff can be given different access. Stock only changes through the receive and adjust endpoints, never directly, including in the Django admin, so every change is in the stock history.

## Images upload straight from the browser to Cloudinary

The backend only signs each upload and then stores the returned `public_id`; files never pass through our server. The API secret never leaves the server, and the signature covers the folder and expires after about an hour. Only images in the `products/` folder can be attached.

## Staff groups are defined in code

Groups are created with `python manage.py setup_groups`, not clicked together in the admin, so every client's copy gets the same groups: Administrator, Katalog, Magacin, Podrška. The command sets each group's exact permission list on every run, so the code is the single source of truth.

## Collection pages keep the order staff chose

Products in a collection carry a position, and `?collection=` sorts by it by default. The filter uses `Exists()`/`Subquery()` rather than a join, so price and stock totals stay correct.

## Cart

**The cart checks stock but doesn't reserve it.** Adding to cart only confirms the quantity is available right now (on_hand − reserved). Stock gets reserved at checkout, when the order is created. Reserving on add-to-cart would let abandoned carts lock up stock for days, and anyone could empty the shop by filling carts. The trade-off: two people can have the last item in their carts and only the first to check out gets it. The cart response flags this (`issue: "out_of_stock"` / `"not_enough_stock"`) so the frontend can warn before checkout.

**Carts always show the current price.** `price_at_add` is stored only to tell the customer "the price changed since you added this" (`price_changed`). Totals use today's price. The price that's legally binding gets frozen on the order, not the cart.

**Guest carts use a random token, not a session.** The API is stateless (JWT), so a guest cart is found by the `X-Cart-Token` header (32 random bytes, unguessable). The frontend stores it and sends it back. Logged-in customers don't need a token; their cart is found through their account, so it follows them across devices. CORS must allow the `X-Cart-Token` header once the frontend is on another domain.

**Merging after login is an explicit call.** After login the frontend calls `POST /api/cart/merge/` with the guest token. Guest quantities are added to the customer's cart, capped at available stock (but the customer's own quantities are never reduced), items no longer for sale are dropped, and the guest cart is marked `converted` so its token stops working. Calling it twice changes nothing. Kept out of the login view so login stays about authentication only.

**One active cart per customer, enforced by the database.** A partial unique constraint (`user` where `status = 'active'`) plus a check that every cart has a user or a token. Old carts stay as `converted`/`abandoned` rows for later analytics instead of being deleted.

**Cart changes lock the cart row.** `add_item`, `set_quantity` and `merge_guest_cart` take `select_for_update()` on the cart. Without it, two fast clicks on "add to cart" both try to insert the same line and one fails on the unique constraint (tested: `test_cart_concurrency.py`).

## Shipping

**Couriers sit behind one interface, so the app isn't tied to any courier.** 

Orders and the dashboard only call `get_provider(code)` and the `CourierProvider` methods (`create_shipment`, `get_label`, `track`, `cancel`) in `shipping/couriers.py`. Each courier is one class registered in `PROVIDERS`. The `manual` provider (staff type in the tracking number from the courier's own website) works with any courier, so every shop can launch without an integration. A real courier means writing one adapter, with its API keys in that client's environment variables. The interface will probably change a bit when the first real adapter is written. That's expected.

**The list of couriers lives in code, not in the database or in model choices.** 

A method's `courier` is checked with a validator against `PROVIDERS`, not with `choices=`, so adding a courier needs no migration. Staff can't pick a courier that has no adapter.

**Shipping price is flat, with an optional free-shipping threshold.** 

`price_for(subtotal)` is the single place that rule lives, and checkout will call it. "Free over" means *at least*: 5000 exactly ships free. Weight or zone pricing gets added only when a client needs it.

**Shipping methods are deactivated, never deleted.** 

Old orders point to them. Orders also keep their own copy of the name and price, so editing a method never changes past orders.

**In-store pickup is just a method with `requires_address = False`.** 

Checkout will skip the address for it.

**Free shipping**

Free-shipping threshold is checked against the subtotal after the discount. Money is rounded half up (ROUND_HALF_UP). PDV is computed on the grand total from settings.PDV_RATE and copied onto each order.


Guests see their order through a signed link (django.core.signing, salt orders.guest-access, no expiry). The guest view hides the phone and masks the email.
Guest orders are not attached to an account if the guest registers later."
Customer order URLs use the order number.

The staff order detail includes allowed_actions, computed from the same status machine, so the dashboard never duplicates the rules." "Staff action errors: 409 when the order's state doesn't allow it, 400 for bad input.