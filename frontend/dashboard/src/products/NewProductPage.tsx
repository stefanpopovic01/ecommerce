import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { useCan } from "../auth/staff";
import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";

import type { Category } from "./categories";
import { stateText } from "./navigation";
import styles from "./NewProductPage.module.css";
import { ProductForm, ProductFormSkeleton } from "./ProductForm";
import formStyles from "./ProductForm.module.css";
import { ProductError } from "./ProductPage";
import pageStyles from "./ProductPage.module.css";
import { emptyFormValues, toApi, type ProductFormValues } from "./productValues";
import { useCategories, useCreateProduct } from "./queries";
import { VariantFields } from "./VariantFields";
import {
  checkVariant,
  hasProblems,
  NO_PROBLEMS,
  startingStock,
  variantErrorMessages,
  variantToApi,
  variantValues,
  type VariantProblems,
  type VariantValues,
} from "./variantValues";

/** One variant in the form. `key` tells React which is which while variants come and go. */
type DraftVariant = { key: number; values: VariantValues };

let nextKey = 0;
const draftVariant = (): DraftVariant => ({ key: nextKey++, values: variantValues(null) });
const UNTOUCHED = JSON.stringify([variantValues(null)]);

/** /proizvodi/novi: a new product with its variants, saved together. */
export function NewProductPage() {
  const categories = useCategories();
  const listSearch = stateText(useLocation().state, "listSearch");

  return (
    <>
      <Link to={{ pathname: "/proizvodi", search: listSearch }} className={pageStyles.back}>
        ← Proizvodi
      </Link>
      <PageHeader title="Novi proizvod" />
      {categories.isPending ? (
        <ProductFormSkeleton />
      ) : categories.isError ? (
        <ProductError error={categories.error} onRetry={() => void categories.refetch()} />
      ) : (
        <NewProduct categories={categories.data} listSearch={listSearch} />
      )}
    </>
  );
}

function NewProduct({ categories, listSearch }: { categories: Category[]; listSearch: string }) {
  const navigate = useNavigate();
  const create = useCreateProduct();
  const canSetStock = useCan()("catalog.change_inventory");
  const [initial] = useState(emptyFormValues);
  const [variants, setVariants] = useState(() => [draftVariant()]);
  // What the form found wrong with each variant, by key.
  const [checked, setChecked] = useState<Record<number, VariantProblems>>({});

  // The API names a variant by its place in the list: {"variants": {"1": {"sku": [...]}}}.
  const body = create.error instanceof ApiError && create.error.status === 400 ? create.error.body : null;
  const apiVariants: unknown = typeof body === "object" && body !== null && "variants" in body ? body.variants : null;
  const fromApi = (index: number) =>
    typeof apiVariants === "object" && apiVariants !== null && !Array.isArray(apiVariants)
      ? variantErrorMessages((apiVariants as Record<string, unknown>)[index])
      : {};

  function change(key: number, values: VariantValues) {
    setVariants((old) => old.map((variant) => (variant.key === key ? { key, values } : variant)));
    // Fixing a field clears its message as you type, like in the variant dialog.
    setChecked((old) => ({ ...old, [key]: checkVariant(values) }));
  }

  function remove(key: number) {
    setVariants((old) => old.filter((variant) => variant.key !== key));
    // The API's errors point at places in the list, and those just moved: drop them.
    create.reset();
  }

  /** Each variant's own checks, and the same SKU written twice in this form. */
  function checkVariants() {
    const problems: Record<number, VariantProblems> = {};
    const firstWithSku = new Map<string, number>();
    variants.forEach((variant, index) => {
      const found = checkVariant(variant.values);
      const sku = variant.values.sku.trim();
      const earlier = firstWithSku.get(sku);
      if (sku !== "" && earlier !== undefined) {
        found.fields.sku = `Ista šifra je već upisana kod varijante ${earlier + 1}.`;
      } else if (sku !== "") {
        firstWithSku.set(sku, index);
      }
      problems[variant.key] = found;
    });
    setChecked(problems);
    return !Object.values(problems).some(hasProblems);
  }

  function submit(values: ProductFormValues) {
    create.mutate(
      {
        ...toApi(values),
        variants: variants.map(({ values }) => ({
          ...variantToApi(values),
          stock: startingStock(values, canSetStock),
        })),
      },
      {
        onSuccess: (product) =>
          navigate(`/proizvodi/${product.id}`, { state: { listSearch, message: "Proizvod je napravljen." } }),
      },
    );
  }

  return (
    <ProductForm
      initial={initial}
      categories={categories}
      onSubmit={submit}
      pending={create.isPending}
      error={create.error}
      cancelTo={{ pathname: "/proizvodi", search: listSearch }}
      autoSlug
      extraDirty={JSON.stringify(variants.map((variant) => variant.values)) !== UNTOUCHED}
      extraCheck={checkVariants}
    >
      <section className={formStyles.panel}>
        <h2>Varijante</h2>
        <p className={formStyles.hint}>
          Varijanta nosi šifru, cenu i stanje. Proizvod koji se prodaje u jednom obliku ima jednu; dodajte ih još ako
          dolazi u više veličina ili nijansi.
        </p>
        {variants.map((variant, index) => {
          const own = checked[variant.key] ?? NO_PROBLEMS;
          return (
            <fieldset key={variant.key} className={styles.variant}>
              <legend>Varijanta {index + 1}</legend>
              <VariantFields
                idPrefix={`variant-${variant.key}`}
                values={variant.values}
                onChange={(values) => change(variant.key, values)}
                problems={{ fields: { ...fromApi(index), ...own.fields }, rows: own.rows }}
                isNew
                canSetStock={canSetStock}
              />
              {variants.length > 1 && (
                <button
                  type="button"
                  className={`button button-small ${styles.remove}`}
                  onClick={() => remove(variant.key)}
                >
                  Ukloni varijantu {index + 1}
                </button>
              )}
            </fieldset>
          );
        })}
        <button
          type="button"
          className={`button ${styles.add}`}
          onClick={() => setVariants((old) => [...old, draftVariant()])}
        >
          Dodaj još jednu varijantu
        </button>
      </section>
    </ProductForm>
  );
}
