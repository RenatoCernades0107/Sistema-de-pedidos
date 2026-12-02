import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Motor CAD en Python: su .venv trae JS de terceros.
    "cad/**",
    // La tienda online es otra app (con su propio eslint): ver `tienda/`.
    "tienda/**",
  ]),
  {
    // Los scripts de `scripts/` los corre Node a mano, fuera del bundle: son CJS
    // y `require` es su forma de importar, no un descuido.
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
]);

export default eslintConfig;
