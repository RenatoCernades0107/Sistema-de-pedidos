import { describe, expect, it } from "vitest";
import { rucValido, validarDocumento } from "./validaciones";

describe("documentos", () => {
  it("valida el RUC con su dígito verificador", () => {
    expect(rucValido("20100070970")).toBe(true);
    expect(rucValido("20100070971")).toBe(false);
    expect(rucValido("30100070970")).toBe(false);
  });
  it("valida DNI", () => {
    expect(validarDocumento("DNI", "12345678")).toBeNull();
    expect(validarDocumento("DNI", "1234")).not.toBeNull();
  });
});
