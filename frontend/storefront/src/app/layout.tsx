import type { Metadata } from "next";

import "./globals.css";

// Placeholders until the shop's name and description are decided with the client.
export const metadata: Metadata = {
  title: "Prodavnica",
  description: "Online prodavnica",
};

// The root layout wraps every page; it's the only place with <html> and <body>.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="sr">
      <body>{children}</body>
    </html>
  );
}
