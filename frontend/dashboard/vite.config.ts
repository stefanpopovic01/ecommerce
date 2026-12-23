import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // The backend allows exactly this origin (FRONTEND_ORIGINS in backend/.env). If 5173 is
    // taken, fail loudly instead of moving to 5174, where every API call would hit CORS.
    port: 5173,
    strictPort: true,
  },
});
