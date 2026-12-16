/**
 * Building Cloudinary delivery URLs. Files are stored once at full quality; each URL
 * says how to deliver them (size, crop, format, quality) and Cloudinary makes and caches
 * that version on first request.
 *
 *   f_auto  the best format the visitor's browser supports
 *   q_auto  the lowest quality that still looks the same to the eye
 */
const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
if (!cloudName) {
  throw new Error("NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME is not set. Copy .env.example to .env.local.");
}

const base = `https://res.cloudinary.com/${cloudName}`;

/**
 * A photo with its whole transform spelled out, e.g. for a link preview:
 * cloudinaryImage("products/serum", "c_fill,w_1200,h_630,f_jpg,q_auto").
 * (Photos on the page itself go through next/image and cloudinary-loader.ts instead.)
 */
export function cloudinaryImage(publicId: string, transform: string): string {
  return `${base}/image/upload/${transform}/${publicId}`;
}

/** A video, e.g. cloudinaryVideo("site/hero", "w_1920"). */
export function cloudinaryVideo(publicId: string, transform: string): string {
  return `${base}/video/upload/f_auto:video,q_auto,${transform}/${publicId}`;
}

/** A still frame of a video, as an image (so_0 = the first frame). */
export function cloudinaryVideoFrame(publicId: string, transform: string): string {
  return `${base}/video/upload/so_0,f_auto,q_auto,${transform}/${publicId}.jpg`;
}
