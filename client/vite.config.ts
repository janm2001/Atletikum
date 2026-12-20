import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { fileURLToPath, URL } from "node:url";

// Only CI with all three private build variables should upload source maps.
const uploadMaps = Boolean(
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT,
);
export default defineConfig({
  plugins: [
    react(),
    uploadMaps && sentryVitePlugin({
      telemetry: false,
      sourcemaps: { delete: true },
    }),
  ],
  build: { sourcemap: uploadMaps ? "hidden" : false },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    proxy: {
      "/uploads": "http://localhost:5001",
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    // Let jsdom supply localStorage even when Node enables its own Web Storage.
    execArgv: process.allowedNodeEnvironmentFlags.has("--no-experimental-webstorage")
      ? ["--no-experimental-webstorage"]
      : [],
  },
});
