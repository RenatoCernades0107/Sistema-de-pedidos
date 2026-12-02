import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import type { LineaCarrito } from "@/lib/dominio/tipos";
import { aConfiguracion, valoresIniciales } from "@/lib/configurador/motor";
import { cajaAcrilico } from "@/lib/configurador/plantillas/caja-acrilico";
import { precioConfiguracion } from "@/lib/precios";
import { MATERIALES } from "./datos/materiales";
import { pedidosMock, preciosMock } from "./comercial";

const ctx = { materiales: MATERIALES };
const v = valoresIniciales(cajaAcrilico, ctx);
const linea: LineaCarrito = {
  id: "l1", tipo: "personalizado", productoId: "caja-a-medida", nombre: "Caja", resumen: [],
  configuracion: aConfiguracion(cajaAcrilico, v, ctx, "demo"), proceso: "fabricacion", cantidad: 1,
  precioUnitario: 0.01, precioEstimado: false, requiereRevision: false, plazoDias: 4, ilustracion: "caja", creadaEn: new Date().toISOString(),
};

describe("backend simulado", () => {
  it("recalcula un precio manipulado en el navegador", async () => {
    const [r] = await preciosMock.revalidar([linea]);
    expect(r.valida).toBe(true);
    expect(r.precioUnitario).toBe(precioConfiguracion(cajaAcrilico, v, ctx).unitario);
  });
  it("rechaza configuraciones fuera de las reglas", async () => {
    const mala = { ...linea, configuracion: { ...linea.configuracion!, valores: { ...linea.configuracion!.valores, ancho: 5000 } } };
    const [r] = await preciosMock.revalidar([mala]);
    expect(r.valida).toBe(false);
  });
  it("crea el pedido con el precio del servidor y es idempotente", async () => {
    const s = {
      claveIdempotencia: "clave-prueba-1", comprobante: "boleta" as const, pago: "transferencia" as const,
      cliente: { nombre: "Ana Pérez", email: "ana@example.com", telefono: "987654321", tipoDocumento: "DNI" as const, numeroDocumento: "12345678" },
      entrega: { tipo: "recojo" as const, tienda: "Demo" }, lineas: [linea],
    };
    const a = await pedidosMock.crear(s);
    const b = await pedidosMock.crear(s);
    expect(a.ok && b.ok && a.dato.codigo === b.dato.codigo).toBe(true);
    if (a.ok) expect(a.dato.lineas[0].precioUnitario).toBeGreaterThan(1);
  });
});
