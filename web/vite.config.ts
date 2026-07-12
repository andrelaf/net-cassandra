import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Proxy /api -> API .NET (porta 5099). Mantém EventSource (SSE) na mesma origem,
// evitando problemas de CORS no streaming do benchmark.
// Usamos 127.0.0.1 (não "localhost") no target para evitar o ECONNREFUSED quando o
// Node resolve localhost para ::1 (IPv6) no Windows.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5233,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5099",
        changeOrigin: true,
      },
    },
  },
});
