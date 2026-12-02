import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Lógica pura de la tienda: motor de configuración, precios simulados, carrito. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: { environment: "node", include: ["lib/**/*.test.ts"] },
});
