import { describe, expect, it } from "vitest";
import { aGuardado, aPantalla, contextoEncadenado, sugerenciasDeContexto, tiposQueEmpiezan, usaContexto } from "@/lib/chat/referencias";
import { TIPOS_WHATSAPP, type Referencia } from "@/lib/chat/tipos";
import { fichaWhatsApp, partesWhatsApp, textoReferenciaWhatsApp } from "./espacio";

describe("Referencias y texto de WhatsApp", () => {
  it("usa el formato de venta de la plancha sin trasladar datos de stock", () => {
    const plancha: Referencia = {
      alias: "r1", tipo: "plancha", id: "f:formato", etiqueta: "Plancha",
      detalle: "Sin stock",
      datos: { material: "Acrílico", color: "Cristal", espesorMm: 3, medida: "122 × 244", disponible: false },
    };
    expect(textoReferenciaWhatsApp(plancha)).toBe("Acrílico · Cristal · 3 mm · 122 × 244 cm");
    expect(textoReferenciaWhatsApp({ ...plancha, id: "g:grupo" })).toBeNull();
  });

  it("muestra el texto del cliente y mantiene el contexto para la cotización", () => {
    const cliente: Referencia = {
      alias: "r1", tipo: "cliente", id: "245", etiqueta: "Juana Pérez", datos: { documento: "12345678" },
    };
    const pantalla = aPantalla("@r1 @", [cliente], fichaWhatsApp);
    expect(pantalla.texto).toBe("Juana Pérez · DNI 12345678 @");
    expect(aGuardado(pantalla)).toBe("@r1 @");
    const contexto = contextoEncadenado(pantalla, pantalla.texto.length - 1);
    expect(usaContexto("cotizacion", contexto)).toBe(true);
    expect(sugerenciasDeContexto(contexto, true)).toContainEqual({ tipo: "cotizacion", texto: "Cotizaciones de Juana Pérez" });
    expect(tiposQueEmpiezan("cot")).toEqual([]);
    expect(tiposQueEmpiezan("cot", TIPOS_WHATSAPP)).toEqual(["cotizacion"]);
  });

  it("divide un mensaje largo y conserva los ítems, los enlaces y el texto Unicode", () => {
    const renglones = Array.from({ length: 250 }, (_, i) => `Ítem ${i + 1} · Pieza de acrílico · S/ 15.00`);
    renglones.push("Total S/ 3750.00", "https://example.com/ver-diseno/123");
    const partes = partesWhatsApp(renglones.join("\n"));
    expect(partes.length).toBeGreaterThan(1);
    expect(partes.every((p) => p.length <= 4000)).toBe(true);
    expect(partes.join("\n").split("\n")).toEqual(renglones);
    const palabra = "a".repeat(3999) + "🙂";
    expect(partesWhatsApp(palabra)).toEqual(["a".repeat(3999), "🙂"]);
  });
});
