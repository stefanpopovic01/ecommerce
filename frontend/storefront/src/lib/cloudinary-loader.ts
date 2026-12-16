"use client";

/**
 * Tells next/image how to get a photo at a given width: from Cloudinary, which resizes
 * it. next/image calls this once per width it lists in the srcset, and the browser picks
 * the one that fits the screen. `src` is the photo's Cloudinary public_id, as the API
 * sends it ("products/seed-abc").
 *
 *   c_limit  shrink to this width, never enlarge
 *   f_auto   the best format the browser supports (AVIF, WebP...)
 *   q_auto   the lowest quality that still looks the same
 */
export default function cloudinaryLoader({ src, width }: { src: string; width: number }) {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  return `https://res.cloudinary.com/${cloudName}/image/upload/c_limit,w_${width},f_auto,q_auto/${src}`;
}
