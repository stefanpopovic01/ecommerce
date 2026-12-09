## Products are archived, never deleted

The staff API has no `DELETE` for products, even for staff with the delete permission. Stock history and orders reference their variants, so removal means `status = archived`, which hides the product from the shop while keeping its history intact.

## Staff product search uses `Exists()` for SKUs

Searching variant SKUs through a join multiplies rows and inflates the annotated stock totals. A subquery leaves the totals untouched.