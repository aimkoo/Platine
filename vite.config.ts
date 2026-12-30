import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  // Aucun fichier recopié en « data: » dans le code : la politique de sécurité (CSP) les bloque.
  build: { assetsInlineLimit: 0 },
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
});
