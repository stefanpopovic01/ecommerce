import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Where the browser may reach outside the shop's own address: the API (cart, checkout,
// account) and this shop's own folder on Cloudinary (photos and the hero video). A path
// in a CSP source narrows it to that folder, not all of Cloudinary.
const api = process.env.NEXT_PUBLIC_API_URL ? new URL(process.env.NEXT_PUBLIC_API_URL).origin : "";
const cloudinary = `https://res.cloudinary.com/${process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME}/`;
// Google login's button (login and registration pages only): exactly the addresses Google
// documents for its Identity Services with a CSP, nothing else of Google's.
const googleLogin = "https://accounts.google.com/gsi/";

/**
 * Content Security Policy: the browser refuses anything a page tries to load or contact
 * outside this list, which limits what injected code could do (docs/decisions.md).
 *
 * 'unsafe-inline' for scripts: Next.js puts small inline scripts in every page (the data
 * React hydrates from). The strict alternative, a random nonce per request, would make
 * every page render per request and lose the pre-built, cached ones. So this CSP doesn't
 * stop an inline script that's already in the page; it stops scripts from other sites,
 * data sent anywhere but our API, and the shop being framed by another site.
 * 'unsafe-inline' for styles: React writes style="" attributes (the bottle's fill).
 * 'unsafe-eval' in development only: React's dev build uses eval for its error overlay.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} ${googleLogin}client`,
  `style-src 'self' 'unsafe-inline' ${googleLogin}style`,
  `frame-src ${googleLogin}`, // the button and its popup are Google's own frames
  `img-src 'self' data: blob: ${cloudinary}`,
  `media-src 'self' ${cloudinary}`,
  "font-src 'self'", // next/font serves Manrope from the shop's own address
  `connect-src 'self' ${api} ${googleLogin}`,
  "frame-ancestors 'none'", // no other site may show the shop in a frame (clickjacking)
  "form-action 'self'", // forms (the search) only send to the shop itself
  "base-uri 'self'",
  "object-src 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  // Don't guess a file's type from its content: a file served as text stays text.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites see only "odsjaj.rs", not the page (the order page sets no-referrer itself).
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The shop uses none of these; a page (or injected code) can't ask for them.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  // HTTPS only, for two years: the browser won't make even a first request over plain http
  // (a typed "http://" or an old link), so it can't be intercepted. Not includeSubDomains or
  // preload: those commit the client's whole domain, and are theirs to decide. Browsers
  // ignore this header on plain-http localhost, so development is unaffected.
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

const nextConfig: NextConfig = {
  // No "X-Powered-By: Next.js" on every response: it isn't a hole, but it tells anyone
  // probing the shop which framework to look up weaknesses for.
  poweredByHeader: false,
  images: {
    // Every photo lives on Cloudinary, which resizes and compresses it, so next/image
    // only builds the URLs (see the loader file) instead of processing images itself.
    loader: "custom",
    loaderFile: "./src/lib/cloudinary-loader.ts",
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
