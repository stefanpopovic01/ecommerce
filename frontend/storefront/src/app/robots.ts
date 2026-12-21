import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site";

/**
 * /robots.txt: crawl everything public, skip what's personal. The account, checkout and
 * order pages are noindex already and only work for one visitor; this just saves crawlers
 * the trip. It isn't protection: robots.txt is a request crawlers choose to follow, and
 * these pages hold nothing without the visitor's own login or token.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/nalog", "/porucivanje", "/porudzbina"],
    },
    sitemap: new URL("/sitemap.xml", SITE_URL).href,
  };
}
