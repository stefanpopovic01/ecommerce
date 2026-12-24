import type { components } from "../lib/api/schema";

export type Category = components["schemas"]["StaffCategory"];

/**
 * Categories for the dropdown, each subcategory right under its parent and named with
 * it ("Nega lica › Serumi"), so two "Serumi" in different places can be told apart.
 */
export function categoryOptions(categories: Category[]) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const childrenOf = (parent: string | null) => categories.filter((category) => (category.parent ?? null) === parent);
  const options: { id: string; label: string }[] = [];

  function add(category: Category, prefix: string) {
    const label = prefix ? `${prefix} › ${category.name}` : category.name;
    options.push({ id: category.id, label });
    for (const child of childrenOf(category.id)) add(child, label);
  }
  // Top level: no parent, or a parent that isn't in the list (shouldn't happen, but then it still shows).
  for (const category of categories) {
    if (!category.parent || !byId.has(category.parent)) add(category, "");
  }
  return options;
}
