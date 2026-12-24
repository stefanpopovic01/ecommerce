import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";

import { PageHeader } from "../components/PageHeader";

import { stateText } from "./navigation";
import { ProductForm, ProductFormSkeleton } from "./ProductForm";
import { ProductError } from "./ProductPage";
import pageStyles from "./ProductPage.module.css";
import { formValues, toApi, type ProductFormValues } from "./productValues";
import type { Category } from "./categories";
import { useCategories, useProduct, useUpdateProduct, type ProductChanges, type ProductDetail } from "./queries";

/** /proizvodi/:id/izmena: the product's own fields. Variants, stock and photos stay on the product page. */
export function ProductEditPage() {
  const { productId = "" } = useParams();
  const product = useProduct(productId);
  const categories = useCategories();
  // The list's filters, passed along so "← Proizvodi" on the product page still finds them.
  const listSearch = stateText(useLocation().state, "listSearch");

  return (
    <>
      <Link to={`/proizvodi/${productId}`} state={{ listSearch }} className={pageStyles.back}>
        ← {product.data?.name ?? "Proizvod"}
      </Link>
      {product.isPending || categories.isPending ? (
        <>
          <PageHeader title="Izmena proizvoda" />
          <ProductFormSkeleton />
        </>
      ) : product.isError || categories.isError ? (
        <ProductError
          error={product.error ?? categories.error ?? new Error()}
          onRetry={() => {
            void product.refetch();
            void categories.refetch();
          }}
        />
      ) : (
        <EditProduct key={productId} product={product.data} categories={categories.data} listSearch={listSearch} />
      )}
    </>
  );
}

function EditProduct({
  product,
  categories,
  listSearch,
}: {
  product: ProductDetail;
  categories: Category[];
  listSearch: string;
}) {
  const navigate = useNavigate();
  const save = useUpdateProduct(product.id);
  // The values as the page opened. Saving sends only what differs from these, so a field
  // someone else changed meanwhile isn't overwritten with the old value shown here.
  const [initial] = useState(() => formValues(product));
  const productPath = `/proizvodi/${product.id}`;

  function backToProduct(message: string) {
    navigate(productPath, { state: { listSearch, message } });
  }

  function submit(values: ProductFormValues) {
    const before: Record<string, unknown> = toApi(initial);
    const changes = Object.fromEntries(
      Object.entries(toApi(values)).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(before[field])),
    ) as ProductChanges;

    if (Object.keys(changes).length === 0) {
      backToProduct("Ništa nije promenjeno.");
      return;
    }
    save.mutate(changes, { onSuccess: () => backToProduct("Izmene su sačuvane.") });
  }

  return (
    <>
      <PageHeader title={`Izmena: ${product.name}`} />
      <ProductForm
        initial={initial}
        categories={categories}
        onSubmit={submit}
        pending={save.isPending}
        error={save.error}
        cancelTo={productPath}
        cancelState={{ listSearch }}
      />
    </>
  );
}
