/**
 * The shop's own public address, e.g. https://www.<client-domain>. Search engines and
 * link previews need full addresses (canonical tags, later the sitemap and social
 * images); with this set as metadataBase in the layout, pages can give paths ("/kategorija/kreme").
 *
 * Required, like the API address: a shop built without it would tell Google its pages
 * live on localhost. Read only on the server, so it doesn't need the NEXT_PUBLIC_ prefix.
 */
const siteUrl = process.env.SITE_URL;
if (!siteUrl) {
  throw new Error("SITE_URL is not set. Copy .env.example to .env.local.");
}

export const SITE_URL = new URL(siteUrl); // also throws if it isn't a valid address

/**
 * The tab title of every "not found" page. Also returned by the product, category and
 * collection pages' metadata for an unknown slug: theirs runs before not-found.tsx's
 * would, so without it the tab would say only the shop's name.
 */
export const NOT_FOUND_TITLE = "Stranica nije pronađena";
