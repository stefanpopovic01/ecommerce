import type { Metadata } from "next";
import { Manrope } from "next/font/google";

import { AccountProvider } from "@/components/AccountProvider";
import { CartDrawer } from "@/components/CartDrawer";
import { CartProvider } from "@/components/CartProvider";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { shop } from "@/config/shop";
import { SITE_URL } from "@/lib/site";

import "./theme.css";
import "./globals.css";

// Downloaded at build time and served from our own domain, so visitors' browsers never
// contact Google. latin-ext carries č, ć, đ, š and ž. Manrope is a variable font: one file
// holds every weight from 200 (the footer wordmark) to 800.
const manrope = Manrope({
  subsets: ["latin", "latin-ext"],
  variable: "--font-manrope",
  display: "swap",
});

export const metadata: Metadata = {
  // Lets pages give paths where a full address is needed (canonical: "/kategorija/kreme").
  metadataBase: SITE_URL,
  // A page sets only its own title ("Serumi"); the template adds the shop's name.
  title: { default: shop.name, template: `%s | ${shop.name}` },
  description: shop.description,
  // Link previews (Facebook, Instagram, Viber, WhatsApp). The picture is opengraph-image.tsx;
  // a page that sets its own openGraph (a product) replaces this whole object, so it repeats
  // siteName and locale itself.
  openGraph: { siteName: shop.name, locale: "sr_RS", type: "website" },
  twitter: { card: "summary_large_image" }, // X and others: the large picture, not a thumbnail
};

// The root layout wraps every page; it's the only place with <html> and <body>.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="sr" className={manrope.variable}>
      <body>
        {/* First thing a keyboard user reaches: jump past the navigation. */}
        <a href="#sadrzaj" className="skip-link">
          Preskoči na sadržaj
        </a>
        {/* Every page can read who is logged in, read and change the cart, and open the drawer. */}
        <AccountProvider>
          <CartProvider>
            <SiteHeader />
            <div id="sadrzaj" className="site-content">
              {children}
            </div>
            <SiteFooter />
            <CartDrawer />
          </CartProvider>
        </AccountProvider>
      </body>
    </html>
  );
}
