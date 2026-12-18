import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In dev the API runs on :8000 and Vite proxies /api to it, so the browser sees one origin (cookies just work).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8000" } },
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: { three: ["three", "@react-three/fiber", "@react-three/drei"] } } },
  },
});
