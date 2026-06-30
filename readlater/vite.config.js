import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // During local `vite dev`, forward /api calls to `vercel dev`
      // (run `vercel dev` instead of `vite dev` if you want /api to work locally
      // without a separate server — see README).
    },
  },
});
