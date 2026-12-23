// Types for our VITE_ variables. Everything in them is built into the public JS bundle,
// so only public values belong here (the API address), never a secret.
interface ImportMetaEnv {
  readonly VITE_API_URL: string;
  readonly VITE_CLOUDINARY_CLOUD_NAME?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
