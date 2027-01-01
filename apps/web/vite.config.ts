import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
export default defineConfig({
  optimizeDeps: { exclude: ["maplibre-gl"] },
  plugins: [tailwindcss(), sveltekit({ adapter: adapter() })],
});
