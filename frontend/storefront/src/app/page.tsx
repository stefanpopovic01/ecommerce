import { HomeCategories } from "@/components/HomeCategories";
import { HomeCollections } from "@/components/HomeCollections";
import { HomeHero } from "@/components/HomeHero";

// The page is built once and cached; a request after 60 seconds gets the cached page and
// triggers a rebuild in the background, so a changed price shows within about a minute.
// If Django is down during a rebuild, the last good page keeps being served.
export const revalidate = 60;

// The home page: a list of sections, top to bottom. Each section fetches its own data.
export default function HomePage() {
  return (
    <main>
      <HomeHero />
      <HomeCollections />
      <HomeCategories />
    </main>
  );
}
