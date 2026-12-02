import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Las copias deben ser idénticas al original del sistema administrativo (si está en el repo). */
const COPIAS = [
  ["lib/compartido/cortes/optimizador.ts", "../lib/cortes/optimizador.ts"],
  ["lib/compartido/cortes/optimizador.test.ts", "../lib/cortes/optimizador.test.ts"],
];

describe("código compartido", () => {
  for (const [copia, original] of COPIAS) {
    it.skipIf(!existsSync(original))(`${copia} es idéntica a ${original}`, () => {
      expect(readFileSync(copia, "utf8")).toBe(readFileSync(original, "utf8"));
    });
  }
});
