/**
 * La audiencia de Odoo para el marketing por WhatsApp: quién compró policarbonato
 * (ventas confirmadas), cuánto y cuándo, con su número de WhatsApp.
 */

import { telefonoWhatsApp } from "../compartir";
import { normalizarCorreo } from "../marketing/contactos";
import type { ClienteOdooPc } from "../marketing/tipos";
import { camposExistentes, ejecutar, idDe, nombreDe, texto } from "./rpc";

type Fila = Record<string, unknown>;

const PAGINA = 2000;
const numero = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Una línea de venta de policarbonato, ya leída de Odoo. */
export type LineaVentaPc = {
  partnerId: number;
  cantidad: number;
  /** "YYYY-MM-DD" o null. */
  fecha: string | null;
  /** Código del producto (default_code), si lo tiene. */
  codigo: string | null;
};

/** Lo que hace falta de un `res.partner` para agrupar. */
export type PartnerPc = {
  id: number;
  nombre: string;
  esEmpresa: boolean;
  /** La empresa a la que pertenece (commercial_partner_id o parent_id); null si es él mismo. */
  empresaId: number | null;
  /** Números en orden de preferencia (mobile, phone), tal como están en Odoo. */
  telefonos: (string | null)[];
  /** RUC o DNI (`vat`), correo, web y ciudad, tal como están en Odoo. */
  documento?: string | null;
  email?: string | null;
  web?: string | null;
  ciudad?: string | null;
};

/** El RUC (11 dígitos) de un `vat` de Odoo ("20123456789", "PE20123456789", "20-123…"). */
export function rucDe(vat: string | null | undefined): string | null {
  const digitos = (vat ?? "").replace(/\D/g, "");
  return /^(10|15|17|20)\d{9}$/.test(digitos) ? digitos : null;
}

/** El primer valor no vacío entre la empresa y el contacto. */
const primero = <K extends "documento" | "web" | "ciudad">(
  clave: K,
  ...ps: (PartnerPc | undefined)[]
): string | null => {
  for (const p of ps) {
    const v = p?.[clave];
    if (v) return v;
  }
  return null;
};

const primerTelefono = (p: PartnerPc | undefined): string | null => {
  for (const t of p?.telefonos ?? []) {
    const n = telefonoWhatsApp(t);
    if (n) return n;
  }
  return null;
};

/**
 * Junta las líneas por empresa (el partner comercial) o, si el contacto no tiene
 * empresa, por el propio contacto. `nombre` es el contacto que compró (el de más
 * unidades), `empresa` la empresa. El teléfono: el primero válido de los contactos
 * (mobile, luego phone) y, si ninguno, el de la empresa. Ordenado por unidades.
 */
export function agruparLineasPorPartner(lineas: LineaVentaPc[], partners: Map<number, PartnerPc>): ClienteOdooPc[] {
  type Grupo = {
    clave: number;
    unidades: number;
    ultimaCompra: string | null;
    productos: Set<string>;
    /** Unidades por contacto, para elegir el nombre y el orden de los teléfonos. */
    contactos: Map<number, number>;
  };
  const grupos = new Map<number, Grupo>();

  for (const l of lineas) {
    const partner = partners.get(l.partnerId);
    const clave = partner?.empresaId && partner.empresaId !== l.partnerId ? partner.empresaId : l.partnerId;
    let g = grupos.get(clave);
    if (!g) {
      g = { clave, unidades: 0, ultimaCompra: null, productos: new Set(), contactos: new Map() };
      grupos.set(clave, g);
    }
    g.unidades += l.cantidad;
    if (l.fecha && (!g.ultimaCompra || l.fecha > g.ultimaCompra)) g.ultimaCompra = l.fecha;
    if (l.codigo) g.productos.add(l.codigo);
    g.contactos.set(l.partnerId, (g.contactos.get(l.partnerId) ?? 0) + l.cantidad);
  }

  const resultado: ClienteOdooPc[] = [];
  for (const g of grupos.values()) {
    const contactos = [...g.contactos.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
    const empresa = partners.get(g.clave);
    // El contacto que da el nombre: el de más unidades que no sea la empresa misma.
    const principalId = contactos.find((id) => id !== g.clave) ?? g.clave;
    const principal = partners.get(principalId);
    const esContactoDeEmpresa = principalId !== g.clave;

    let telefono: string | null = null;
    for (const id of contactos) {
      if (id === g.clave) continue;
      telefono = primerTelefono(partners.get(id));
      if (telefono) break;
    }
    telefono ??= primerTelefono(empresa);

    const nombre = principal?.nombre ?? empresa?.nombre ?? `Cliente ${g.clave}`;
    const nombreEmpresa = esContactoDeEmpresa ? (empresa?.nombre ?? null) : empresa?.esEmpresa ? empresa.nombre : null;

    let ruc: string | null = null;
    for (const p of [empresa, principal]) ruc ??= rucDe(p?.documento);

    resultado.push({
      partnerId: g.clave,
      nombre,
      empresa: nombreEmpresa,
      telefono,
      ruc,
      email: normalizarCorreo(principal?.email) ?? normalizarCorreo(empresa?.email),
      sitioWeb: primero("web", empresa, principal),
      ciudad: primero("ciudad", empresa, principal),
      ultimaCompra: g.ultimaCompra,
      unidades: Math.round(g.unidades * 1000) / 1000,
      productos: [...g.productos].sort(),
    });
  }
  return resultado.sort((a, b) => b.unidades - a.unidades || a.nombre.localeCompare(b.nombre));
}

const fecha = (v: unknown): string | null => (typeof v === "string" && v.length >= 10 ? v.slice(0, 10) : null);

async function leerPorIds(modelo: string, ids: number[], fields: string[]): Promise<Fila[]> {
  const filas: Fila[] = [];
  for (let i = 0; i < ids.length; i += PAGINA) {
    filas.push(...(await ejecutar<Fila[]>(modelo, "read", [ids.slice(i, i + PAGINA)], { fields })));
  }
  return filas;
}

const DOMINIO_PC = [
  ["state", "in", ["sale", "done"]],
  "|",
  ["product_id.default_code", "=like", "PC%"],
  ["product_id.categ_id.name", "ilike", "policarbonato"],
];

/** Quién compró policarbonato en Odoo (ventas confirmadas), agrupado por empresa. */
export async function clientesQueCompraronPolicarbonato(): Promise<ClienteOdooPc[]> {
  const camposLinea = await camposExistentes("sale.order.line", ["order_partner_id", "order_id", "product_uom_qty", "product_id", "create_date"]);
  const conPartner = camposLinea.includes("order_partner_id");

  const filas: Fila[] = [];
  for (let offset = 0; ; offset += PAGINA) {
    const pagina = await ejecutar<Fila[]>("sale.order.line", "search_read", [DOMINIO_PC], {
      fields: camposLinea,
      order: "id",
      offset,
      limit: PAGINA,
    });
    filas.push(...pagina);
    if (pagina.length < PAGINA) break;
  }
  if (filas.length === 0) return [];

  // Sin `order_partner_id` (versiones viejas): el cliente sale del pedido.
  const partnerDePedido = new Map<number, number>();
  if (!conPartner) {
    const pedidos = [...new Set(filas.map((f) => idDe(f.order_id)).filter((x): x is number => !!x))];
    for (const p of await leerPorIds("sale.order", pedidos, ["partner_id"])) {
      const partner = idDe(p.partner_id);
      if (partner) partnerDePedido.set(p.id as number, partner);
    }
  }

  // El código de cada producto (el nombre del many2one no siempre lo trae).
  const productoIds = [...new Set(filas.map((f) => idDe(f.product_id)).filter((x): x is number => !!x))];
  const codigos = new Map<number, string | null>();
  for (const p of await leerPorIds("product.product", productoIds, ["default_code"])) {
    codigos.set(p.id as number, texto(p.default_code));
  }
  const codigoDe = (m: unknown): string | null => {
    const id = idDe(m);
    const codigo = id ? codigos.get(id) : null;
    if (codigo) return codigo;
    return nombreDe(m)?.match(/^\[([^\]]+)\]/)?.[1] ?? null;
  };

  const lineas: LineaVentaPc[] = filas.flatMap((f) => {
    const partnerId = conPartner ? idDe(f.order_partner_id) : partnerDePedido.get(idDe(f.order_id) ?? 0) ?? null;
    if (!partnerId) return [];
    return [{ partnerId, cantidad: numero(f.product_uom_qty), fecha: fecha(f.create_date), codigo: codigoDe(f.product_id) }];
  });

  const camposPartner = await camposExistentes("res.partner", [
    "name",
    "phone",
    "mobile",
    "is_company",
    "parent_id",
    "commercial_partner_id",
    "vat",
    "email",
    "website",
    "city",
  ]);
  const aPartner = (f: Fila): PartnerPc => {
    const empresaId = idDe(f.commercial_partner_id) ?? idDe(f.parent_id);
    return {
      id: f.id as number,
      nombre: texto(f.name) ?? "(sin nombre)",
      esEmpresa: f.is_company === true,
      empresaId: empresaId && empresaId !== f.id ? empresaId : null,
      telefonos: [texto(f.mobile), texto(f.phone)],
      documento: texto(f.vat),
      email: texto(f.email),
      web: texto(f.website),
      ciudad: texto(f.city),
    };
  };

  const partners = new Map<number, PartnerPc>();
  const contactos = [...new Set(lineas.map((l) => l.partnerId))];
  for (const f of await leerPorIds("res.partner", contactos, camposPartner)) partners.set(f.id as number, aPartner(f));
  const empresas = [...new Set([...partners.values()].map((p) => p.empresaId).filter((x): x is number => !!x && !partners.has(x)))];
  for (const f of await leerPorIds("res.partner", empresas, camposPartner)) partners.set(f.id as number, aPartner(f));

  return agruparLineasPorPartner(lineas, partners);
}

/** Un producto que compró un cliente, con las unidades y su categoría. */
export type CompraDeCliente = { producto: string; categoria: string | null; unidades: number };

/**
 * Lo que compró un partner (y sus contactos) en ventas confirmadas: los productos
 * con más unidades primero. Para clasificar a quien no tiene web (personas naturales).
 */
export async function comprasDePartner(partnerId: number, limite = 15): Promise<CompraDeCliente[]> {
  const filas = await ejecutar<Fila[]>(
    "sale.order.line",
    "search_read",
    [[["state", "in", ["sale", "done"]], ["order_id.partner_id", "child_of", partnerId]]],
    { fields: ["product_id", "product_uom_qty"], order: "id desc", limit: 500 },
  );
  const porProducto = new Map<number, { nombre: string; unidades: number }>();
  for (const f of filas) {
    const id = idDe(f.product_id);
    if (!id) continue;
    const previo = porProducto.get(id) ?? { nombre: nombreDe(f.product_id) ?? `Producto ${id}`, unidades: 0 };
    previo.unidades += numero(f.product_uom_qty);
    porProducto.set(id, previo);
  }
  const top = [...porProducto.entries()].sort((a, b) => b[1].unidades - a[1].unidades).slice(0, limite);
  if (top.length === 0) return [];
  const categorias = new Map<number, string | null>();
  for (const p of await leerPorIds("product.product", top.map(([id]) => id), ["categ_id"])) {
    categorias.set(p.id as number, nombreDe(p.categ_id));
  }
  return top.map(([id, p]) => ({
    producto: p.nombre,
    categoria: categorias.get(id) ?? null,
    unidades: Math.round(p.unidades * 1000) / 1000,
  }));
}
