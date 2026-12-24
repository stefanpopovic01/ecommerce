import { api } from "../lib/api/client";
import { ApiError } from "../lib/api/query";
import type { components } from "../lib/api/schema";

type UploadSignature = components["schemas"]["UploadSignature"];
type StaffImage = components["schemas"]["StaffImage"];

/** The API's limit per product (ProductImage.MAX_PER_PRODUCT). */
export const MAX_PHOTOS = 10;
// Cloudinary's limit for one image on the free plan; a bigger file is refused there anyway.
const MAX_BYTES = 10 * 1024 * 1024;
// The formats the upload signature allows (IMAGE_FORMATS in the backend).
export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Why a file can't be uploaded, in Serbian, or null if it can. Cloudinary checks the real content too. */
export function fileProblem(file: File) {
  if (!ACCEPTED_TYPES.includes(file.type)) return `${file.name}: samo JPG, PNG ili WebP.`;
  if (file.size > MAX_BYTES) return `${file.name}: veća je od 10 MB. Smanjite je pa pokušajte ponovo.`;
  return null;
}

/** One signature for a batch: it stays valid for about an hour and fits any file in it. */
export async function getUploadSignature() {
  const { data, response } = await api.POST("/api/staff/images/upload-signature/");
  if (!data) throw new ApiError(response.status);
  return data;
}

/**
 * Send one file straight to Cloudinary (never through our server) and return the id it was
 * stored under ("products/abc123"). Product photos and category pictures both use it.
 */
export async function uploadToCloudinary(file: File, signature: UploadSignature) {
  const form = new FormData();
  form.append("file", file);
  form.append("api_key", signature.api_key);
  form.append("timestamp", String(signature.timestamp));
  form.append("folder", signature.folder);
  form.append("allowed_formats", signature.allowed_formats);
  form.append("signature", signature.signature);

  let uploaded: Response;
  try {
    uploaded = await fetch(signature.upload_url, { method: "POST", body: form });
  } catch {
    throw new Error("Otpremanje nije uspelo. Proverite vezu i pokušajte ponovo.");
  }
  if (!uploaded.ok) throw new Error("Cloudinary nije prihvatio fajl. Proverite da je fotografija JPG, PNG ili WebP.");
  const { public_id: publicId } = (await uploaded.json()) as { public_id: string };
  return publicId;
}

/**
 * Upload one photo to Cloudinary, then let the API attach what Cloudinary stored to the
 * product, at the end of its gallery.
 */
export async function addPhoto(productId: string, file: File, signature: UploadSignature) {
  const publicId = await uploadToCloudinary(file, signature);

  const { data, response } = await api.POST("/api/staff/images/", {
    // The schema uses one type for the request and the answer, so it lists id and
    // created_at as required here too. The server sets them and ignores them if sent.
    body: { product: productId, public_id: publicId } as StaffImage,
  });
  if (!data) {
    throw new Error(
      response.status === 400
        ? `Proizvod već ima ${MAX_PHOTOS} fotografija. Obrišite neku pa dodajte novu.`
        : "Fotografija je otpremljena, ali nije dodata proizvodu. Pokušajte ponovo.",
    );
  }
  return data;
}
