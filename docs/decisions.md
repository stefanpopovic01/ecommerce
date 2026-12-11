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