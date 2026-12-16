import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Every photo lives on Cloudinary, which resizes and compresses it, so next/image
    // only builds the URLs (see the loader file) instead of processing images itself.
    loader: "custom",
    loaderFile: "./src/lib/cloudinary-loader.ts",
  },
};

export default nextConfig;
