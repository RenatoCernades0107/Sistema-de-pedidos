/**
 * Lo que la rotación de inventario le pide a Odoo: los movimientos hechos que
 * cruzan el borde de la empresa (clientes, fabricación, ajustes, proveedores) y
 * el stock y el costo de hoy.
 */

import type { MovimientoCrudo } from "../rotacion";
import { campoCantidad, ejecutar, idDe } from "./rpc";

type Fila = Record<string, unknown>;

const PAGINA = 5000;
const numero = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Los usos de ubicación que están fuera de los almacenes y mueven stock de verdad. */
const EXTERNAS = ["customer", "supplier", "production", "inventory"];

/**
 * Los movimientos hechos de unos productos entre `desde` (incluido) y `hasta`
 * (excluido), en "AAAA-MM-DD HH:MM:SS" UTC: lo que entró de fuera y lo que salió
 * hacia fuera de las ubicaciones internas. Lo que se mueve entre almacenes no sale.
 */
export async function movimientosExternos(productoIds: number[], desde: string, hasta: string): Promise<MovimientoCrudo[]> {
  const ids = [...new Set(productoIds)].filter((id) => id > 0);
  if (ids.length === 0) return [];
  const { campoMov } = await campoCantidad();

  const leer = async (internoEs: "location_id" | "location_dest_id") => {
    const externo = internoEs === "location_id" ? "location_dest_id" : "location_id";
    const dominio = [
      ["state", "=", "done"],
      ["product_id", "in", ids],
      [`${internoEs}.usage`, "=", "internal"],
      [`${externo}.usage`, "in", EXTERNAS],
      ["date", ">=", desde],
      ["date", "<", hasta],
    ];
    const filas: Fila[] = [];
    for (let offset = 0; ; offset += PAGINA) {
      const pagina = await ejecutar<Fila[]>("stock.move", "search_read", [dominio], {
        fields: ["product_id", campoMov, "location_id", "location_dest_id", "date"],
        order: "id",
        offset,
        limit: PAGINA,
      });
      filas.push(...pagina);
      if (pagina.length < PAGINA) break;
    }
    return filas;
  };
  const [salen, entran] = await Promise.all([leer("location_id"), leer("location_dest_id")]);

  // El uso de cada ubicación, una sola lectura para todas.
  const ubicaciones = [...new Set([...salen, ...entran].flatMap((m) => [idDe(m.location_id), idDe(m.location_dest_id)]).filter((x): x is number => !!x))];
  const uso = new Map<number, string>();
  if (ubicaciones.length) {
    for (const u of await ejecutar<Fila[]>("stock.location", "read", [ubicaciones], { fields: ["usage"] })) {
      uso.set(u.id as number, String(u.usage ?? ""));
    }
  }

  return [...salen, ...entran].flatMap((m) => {
    const productoId = idDe(m.product_id);
    const fecha = typeof m.date === "string" ? m.date : null;
    if (!productoId || !fecha) return [];
    return [
      {
        productoId,
        fecha,
        cantidad: numero(m[campoMov]),
        desde: uso.get(idDe(m.location_id) ?? 0) ?? "",
        hacia: uso.get(idDe(m.location_dest_id) ?? 0) ?? "",
      },
    ];
  });
}

/** Lo que hay hoy de cada producto en todas las ubicaciones internas. */
export async function stockTotalPorId(productoIds: number[]): Promise<Map<number, number>> {
  const mapa = new Map<number, number>();
  const ids = [...new Set(productoIds)].filter((id) => id > 0);
  if (ids.length === 0) return mapa;
  const filas = await ejecutar<Fila[]>("product.product", "read", [ids], { fields: ["qty_available"] });
  for (const f of filas) mapa.set(f.id as number, numero(f.qty_available));
  return mapa;
}
