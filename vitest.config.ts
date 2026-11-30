import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Pruebas de la zona de sincronización (teléfono ↔ servidor). No hay base de
// datos ni runtime local, y `curl` contra la URL en vivo no puede reproducir
// "sin señal, luego llega un cambio de Telegram": aquí IndexedDB es
// `fake-indexeddb` y el servidor es un `fetch` simulado.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
