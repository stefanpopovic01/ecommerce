import type { Metadata } from "next";

import { HomeAbout } from "@/components/HomeAbout";
import { HomeCategories } from "@/components/HomeCategories";
import { HomeCollections } from "@/components/HomeCollections";
import { HomeCta } from "@/components/HomeCta";
import { HomeFaq } from "@/components/HomeFaq";
import { HomeHero } from "@/components/HomeHero";
import { HomeIngredients } from "@/components/HomeIngredients";
import { HomeSale } from "@/components/HomeSale";

// The page is built once and cached; a request after 60 seconds gets the cached page and
// triggers a rebuild in the background, so a changed price shows within about a minute.
// If Django is down during a rebuild, the last good page keeps being served.
export const revalidate = 60;

// The home page's one address, so links with tracking parameters (?utm_source=...) count
// as this page. Set per page, not in the layout: there it would point every page here.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// The home page: a list of sections, top to bottom. Each section fetches its own data.
export default function HomePage() {
  return (
    <main>
      <HomeHero />
      <HomeCollections />
      <HomeCategories />
      <HomeIngredients />
      <HomeSale />
      <HomeAbout />
      <HomeFaq />
      <HomeCta />
    </main>
  );
}
