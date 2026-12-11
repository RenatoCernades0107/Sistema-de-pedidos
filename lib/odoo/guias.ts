/**
 * La guía de remisión electrónica en Odoo: la entrega de la venta (`stock.picking`
 * de salida) con su pestaña «Personalización Peruana».
 *
 * Es lo que se hacía a mano: en la entrega, marcar «Es Guía Electrónica», llenar
 * peso, modalidad (VENTA), modo de transporte, la factura de referencia y, en la
 * nota, la agencia, el destino y quién recoge; «Generar Guía Electrónica»,
 * «Enviar a SUNAT» y «Generar PDF». Los campos y botones se reconocen por su
 * etiqueta (`lib/guias.ts`), así que no dependen del módulo exacto que los ponga.
 *
 * La guía sale de una entrega ya validada (Realizado): primero baja el stock.
 */

import {
  botonesDeArch,
  botonesDeGuia,
  camposDeGuia,
  camposDeReferencia,
  estadoSunatDe,
  opcionDeSeleccion,
  type ClaveBotonGuia,
  type ClaveCampoGuia,
  type EstadoSunat,
  type MetaCampo,
} from "../guias";
import { crearCliente } from "./clientes";
import { esPdf, pdfDeRegistro } from "./facturas";
import { ejecutar, ErrorOdoo, idDe, nombreDe, registrarReinicio, texto } from "./rpc";
import { buscarDistritoPorUbigeo, DISTRITOS_PERU } from "./ubigeo";

type Fila = Record<string, unknown>;

/* ── Lo que este Odoo llama de cada forma (se lee una vez) ─────────────────── */

const metas = new Map<string, Promise<Record<string, MetaCampo>>>();
const formularios = new Map<string, Promise<string>>();
registrarReinicio(() => {
  metas.clear();
  formularios.clear();
});

function metaDe(modelo: string): Promise<Record<string, MetaCampo>> {
  let m = metas.get(modelo);
  if (!m) {
    m = ejecutar<Record<string, MetaCampo>>(modelo, "fields_get", [], {
      attributes: ["type", "string", "relation", "selection", "readonly"],
    });
    metas.set(modelo, m);
    m.catch(() => metas.delete(modelo));
  }
  return m;
}

/** El XML del formulario de un modelo: `get_views` desde la 16, `fields_view_get` antes. */
function formularioDe(modelo: string): Promise<string> {
  let f = formularios.get(modelo);
  if (!f) {
    f = (async () => {
      try {
        const r = await ejecutar<{ views?: { form?: { arch?: string } } }>(modelo, "get_views", [[[false, "form"]]]);
        return r.views?.form?.arch ?? "";
      } catch {
        const r = await ejecutar<{ arch?: string }>(modelo, "fields_view_get", [], { view_type: "form" });
        return r.arch ?? "";
      }
    })();
    formularios.set(modelo, f);
    f.catch(() => formularios.delete(modelo));
  }
  return f;
}

const json = <T>(nombre: string): Partial<T> => {
  const v = process.env[nombre];
  if (!v?.trim()) return {};
  try {
    return JSON.parse(v) as Partial<T>;
  } catch {
    console.warn(`[guias] ${nombre} no es un JSON válido; se ignora.`);
    return {};
  }
};

async function campos(): Promise<{ meta: Record<string, MetaCampo>; c: Partial<Record<ClaveCampoGuia, string>> }> {
  const meta = await metaDe("stock.picking");
  return { meta, c: camposDeGuia(meta, json<Record<ClaveCampoGuia, string>>("ODOO_GUIA_CAMPOS")) };
}

async function botones(modelo = "stock.picking"): Promise<Partial<Record<ClaveBotonGuia, string>>> {
  const fijados = modelo === "stock.picking" ? json<Record<ClaveBotonGuia, string>>("ODOO_GUIA_BOTONES") : {};
  return botonesDeGuia(botonesDeArch(await formularioDe(modelo)), fijados);
}

/* ── La entrega de la venta ───────────────────────────────────────────────── */

export interface EntregaDeVenta {
  pickingId: number;
  /** "A2/OUT/00369". */
  nombre: string;
  /** `done` cuando ya bajó el stock. */
  estado: string;
  ubicacionId: number | null;
  /** "A2/Stock Andahuaylas". */
  ubicacion: string | null;
}

export type OrigenEntrega = { tipo: "venta" | "pos"; id: number };

/** La entrega de la orden de venta o de la nota de caja, con preferencia por la validada. */
export async function entregaDeVenta(origen: OrigenEntrega): Promise<EntregaDeVenta | null> {
  const filtros: [string, string, unknown][] = [
    ["picking_type_code", "=", "outgoing"],
    ["state", "!=", "cancel"],
  ];
  if (origen.tipo === "pos") {
    const [nota] = await ejecutar<{ picking_ids: number[] }[]>("pos.order", "read", [[origen.id]], {
      fields: ["picking_ids"],
    });
    if (!nota?.picking_ids?.length) return null;
    filtros.push(["id", "in", nota.picking_ids]);
  } else {
    filtros.push(["sale_id", "=", origen.id]);
  }

  const filas = await ejecutar<Fila[]>(
    "stock.picking",
    "search_read",
    [filtros],
    { fields: ["name", "state", "location_id"], order: "id desc" },
  );
  const f = filas.find((x) => x.state === "done") ?? filas[0];
  if (!f) return null;
  return {
    pickingId: f.id as number,
    nombre: texto(f.name) ?? `#${f.id}`,
    estado: texto(f.state) ?? "",
    ubicacionId: idDe(f.location_id),
    ubicacion: nombreDe(f.location_id),
  };
}

export interface MovimientoDeGuia {
  productoId: number;
  producto: string;
  /** Lo que pide la entrega. */
  cantidad: number;
  /** Lo que hay en la ubicación de la entrega (incluye lo que ya reservó). */
  enOrigen: number;
  pesoUnitario: number;
}

/** Los productos de la entrega, con su peso y lo que hay de cada uno en su almacén. */
export async function movimientosDeEntrega(e: EntregaDeVenta): Promise<MovimientoDeGuia[]> {
  const filas = await ejecutar<Fila[]>(
    "stock.move",
    "search_read",
    [[["picking_id", "=", e.pickingId], ["state", "!=", "cancel"]]],
    { fields: ["product_id", "product_uom_qty"] },
  );
  const porProducto = new Map<number, { producto: string; cantidad: number }>();
  for (const f of filas) {
    const id = idDe(f.product_id);
    if (!id) continue;
    const previo = porProducto.get(id) ?? { producto: nombreDe(f.product_id) ?? `#${id}`, cantidad: 0 };
    previo.cantidad += Number(f.product_uom_qty) || 0;
    porProducto.set(id, previo);
  }
  const ids = [...porProducto.keys()];
  if (ids.length === 0) return [];
  const productos = await ejecutar<Fila[]>("product.product", "read", [ids], {
    fields: ["weight", "qty_available"],
    ...(e.ubicacionId ? { context: { location: e.ubicacionId } } : {}),
  });
  const leidos = new Map(productos.map((p) => [p.id as number, p]));
  return ids.map((id) => {
    const p = leidos.get(id);
    const m = porProducto.get(id)!;
    return {
      productoId: id,
      producto: m.producto,
      cantidad: m.cantidad,
      enOrigen: Number(p?.qty_available) || 0,
      pesoUnitario: Number(p?.weight) || 0,
    };
  });
}

/* ── La guía ──────────────────────────────────────────────────────────────── */

export interface GuiaOdoo {
  /** Tiene marcado «Es Guía Electrónica». */
  marcada: boolean;
  /** "T001-00002504", cuando ya se generó. */
  numero: string | null;
  estado: EstadoSunat;
  /** Como lo dice Odoo: "Aceptado". */
  estadoTexto: string | null;
  respuesta: string | null;
  codigoError: string | null;
}

/** El texto de un valor de Odoo: el nombre de un many2one o la etiqueta de una selección. */
function textoDeValor(valor: unknown, meta: MetaCampo | undefined): string | null {
  if (Array.isArray(valor)) return nombreDe(valor);
  if (typeof valor !== "string" || !valor) return null;
  return meta?.selection?.find(([k]) => k === valor)?.[1] ?? valor;
}

export async function leerGuia(pickingId: number): Promise<GuiaOdoo> {
  const { meta, c } = await campos();
  const nombres = Object.values(c).filter((n): n is string => !!n);
  const [f] = nombres.length
    ? await ejecutar<Fila[]>("stock.picking", "read", [[pickingId]], { fields: nombres })
    : [{} as Fila];
  if (!f) throw new ErrorOdoo("La entrega ya no existe en Odoo.");
  const valor = (k: ClaveCampoGuia) => (c[k] ? textoDeValor(f[c[k]!], meta[c[k]!]) : null);
  const numero = valor("guia");
  const estadoTexto = valor("estadoSunat");
  return {
    marcada: c.esGuia ? f[c.esGuia] === true : false,
    numero,
    estado: estadoSunatDe(estadoTexto, !!numero),
    estadoTexto,
    respuesta: valor("respuesta") ?? valor("notaSunat"),
    codigoError: valor("codigoError"),
  };
}

export interface DatosGuia {
  pesoBruto: number;
  /** ISO corto, hora de Lima. */
  fechaTraslado: string;
  fechaEmision: string;
  /** "VENTA". */
  modalidad: string;
  /** "Transporte privado" o "Transporte público". */
  modoTransporte: string;
  vehiculoM1: boolean;
  nota: string;
  llegada?: PuntoDeLlegada | null;
  referencia: { tipo: "FACTURA" | "BOLETA"; numero: string } | null;
  transporte: DatosTransporte;
}

interface PuntoDeLlegada {
  direccion: string;
  ubigeo: string;
}


function camposDeLlegada(meta: Record<string, MetaCampo>, c: Partial<Record<ClaveCampoGuia, string>>) {
  const escribible = (campo: string | undefined) => campo && meta[campo] && !meta[campo].readonly ? campo : undefined;
  const direccion = escribible(c.direccionLlegada);
  const candidatoUbigeo = escribible(c.ubigeoLlegada);
  const ubigeoEsDistrito = !!candidatoUbigeo && meta[candidatoUbigeo].relation === DISTRITOS_PERU;
  const ubigeo = candidatoUbigeo && (meta[candidatoUbigeo].type === "char" || ubigeoEsDistrito) ? candidatoUbigeo : undefined;
  const contacto = escribible(c.contactoLlegada);
  return {
    direccion,
    ubigeo,
    ubigeoEsDistrito,
    contacto: contacto && meta[contacto].relation === "res.partner" ? contacto : "partner_id",
  };
}

export async function direccionDeEntrega(pickingId: number): Promise<string | null> {
  const { meta, c } = await campos();
  const { contacto } = camposDeLlegada(meta, c);
  const [entrega] = await ejecutar<Fila[]>("stock.picking", "read", [[pickingId]], {
    fields: [...new Set(["partner_id", contacto, ...(c.direccionLlegada ? [c.direccionLlegada] : [])])],
  });
  const direccion = c.direccionLlegada && texto(entrega?.[c.direccionLlegada]);
  if (direccion) return direccion;
  const contactoId = idDe(entrega?.[contacto]) ?? idDe(entrega?.partner_id);
  if (!contactoId) return null;
  const [cliente] = await ejecutar<Fila[]>("res.partner", "read", [[contactoId]], { fields: ["contact_address"] });
  return texto(cliente?.contact_address);
}

/** Resuelve el ubigeo real de Odoo y guarda la dirección en la entrega. */
async function valoresDeLlegada(pickingId: number, llegada: PuntoDeLlegada, campos: ReturnType<typeof camposDeLlegada>) {
  const { direccion, ubigeo, ubigeoEsDistrito, contacto } = campos;
  const distrito = await buscarDistritoPorUbigeo(llegada.ubigeo);
  if (!distrito) throw new ErrorOdoo("El ubigeo de llegada no existe en Odoo. Revisa el código de seis dígitos del distrito.");

  if (direccion && ubigeo) return { [direccion]: llegada.direccion, [ubigeo]: ubigeoEsDistrito ? distrito.id : llegada.ubigeo };
  if ((direccion || ubigeo) && contacto === "partner_id") {
    throw new ErrorOdoo("Odoo debe tener configurados tanto la dirección como el ubigeo de llegada de la guía.");
  }

  // Una dirección hija conserva el mismo titular y deja intacta su ficha fiscal.
  const [entrega] = await ejecutar<Fila[]>("stock.picking", "read", [[pickingId]], { fields: ["partner_id"] });
  const clienteId = idDe(entrega?.partner_id);
  if (!clienteId) throw new ErrorOdoo("La entrega no tiene un cliente en Odoo para registrar la dirección de llegada.");
  const ciudadId = idDe(distrito.city_id);
  if (!ciudadId) throw new ErrorOdoo("El distrito de llegada no tiene provincia configurada en Odoo.");

  const [[cliente], [ciudad]] = await Promise.all([
    ejecutar<Fila[]>("res.partner", "read", [[clienteId]], { fields: ["commercial_partner_id"] }),
    ejecutar<Fila[]>("res.city", "read", [[ciudadId]], { fields: ["name", "state_id", "country_id"] }),
  ]);
  const titularId = idDe(cliente?.commercial_partner_id) ?? clienteId;
  const valores = {
    parent_id: titularId,
    type: "delivery",
    street: llegada.direccion,
    street2: false,
    l10n_pe_district: distrito.id,
    city_id: ciudadId,
    city: texto(ciudad?.name) ?? false,
    state_id: idDe(ciudad?.state_id) ?? false,
    country_id: idDe(ciudad?.country_id) ?? false,
  };
  const dominio = Object.entries(valores).map(([campo, valor]) => [campo, "=", valor]);
  const [existente] = await ejecutar<number[]>("res.partner", "search", [dominio], { limit: 1 });
  const contactoId = existente ?? await ejecutar<number>("res.partner", "create", [{
    ...valores,
    name: nombreDe(cliente?.commercial_partner_id) ?? nombreDe(entrega?.partner_id) ?? "Dirección de entrega",
  }]);
  return { [contacto]: contactoId };
}

/**
 * Quién lleva la carga. Con transporte público, la empresa de transporte (la
 * agencia); con privado, el conductor y la placa (SUNAT no los pide si el
 * vehículo es M1 o L).
 */
export interface DatosTransporte {
  transportista: { ruc: string; razonSocial: string; registroMtc: string | null } | null;
  conductor: {
    tipoDocumento: "DNI" | "CE";
    numero: string;
    nombres: string;
    apellidos: string;
    licencia: string | null;
  } | null;
  placa: string | null;
}

/** El valor que Odoo espera en un campo para un texto: la clave de la selección, el id del many2one… */
async function valorPara(meta: MetaCampo | undefined, texto: string): Promise<unknown> {
  if (!meta) return texto;
  if (meta.type === "selection") {
    const opcion = opcionDeSeleccion(meta.selection, texto);
    if (!opcion) throw new ErrorOdoo(`Odoo no tiene la opción «${texto}» en «${meta.string}».`);
    return opcion;
  }
  if (meta.type === "many2one" && meta.relation) {
    const r = await ejecutar<[number, string][]>(meta.relation, "name_search", [texto], { limit: 1 });
    if (!r[0]) throw new ErrorOdoo(`Odoo no tiene «${texto}» en «${meta.string}».`);
    return r[0][0];
  }
  return texto;
}

/** Lo que devuelve un botón: si es un asistente, Odoo quiere que alguien confirme algo. */
const esAsistente = (r: unknown) =>
  !!r && typeof r === "object" && (r as { type?: string }).type === "ir.actions.act_window";

async function pulsar(modelo: string, id: number, metodo: string, que: string) {
  const r = await ejecutar(modelo, metodo, [[id]]);
  if (esAsistente(r)) {
    throw new ErrorOdoo(`Odoo pidió confirmar algo más al ${que}. Termínalo desde Odoo.`);
  }
}

/**
 * Llena la pestaña «Personalización Peruana» de la entrega, genera la guía y la
 * manda a SUNAT. Se puede repetir: si ya tiene número no la vuelve a generar, y si
 * SUNAT ya la aceptó no hace nada.
 */
export async function emitirGuia(e: EntregaDeVenta, datos: DatosGuia): Promise<GuiaOdoo> {
  if (e.estado !== "done") {
    throw new ErrorOdoo(`La entrega ${e.nombre} todavía no está validada en Odoo: primero tiene que bajar el stock.`);
  }
  const previa = await leerGuia(e.pickingId);
  if (previa.numero && datos.llegada) {
    throw new ErrorOdoo(`La guía ${previa.numero} ya fue generada. Vuelve a abrir el formulario para consultar su estado.`);
  }
  if (previa.estado === "aceptada") return previa;

  const { meta, c } = await campos();
  if (!c.esGuia) {
    throw new ErrorOdoo(
      "Este Odoo no tiene el campo «Es Guía Electrónica» en la entrega. Revisa la configuración (npm run odoo:guia).",
    );
  }

  if (!previa.numero) {
    const b = await botones();
    if (!b.generar) {
      throw new ErrorOdoo("No se encontró el botón «Generar Guía Electrónica» en la entrega. Revisa la configuración (npm run odoo:guia).");
    }
    const valores: Record<string, unknown> = { [c.esGuia]: true };
    const poner = async (k: ClaveCampoGuia, v: unknown, comoTexto = false) => {
      const nombre = c[k];
      if (!nombre || v === null || v === undefined || v === "") return;
      valores[nombre] = comoTexto ? await valorPara(meta[nombre], String(v)) : v;
    };
    // Un campo datetime de Odoo pide hora y va en UTC: mediodía de Lima.
    const ponerFecha = (k: ClaveCampoGuia, f: string) => {
      const nombre = c[k];
      if (nombre && f) valores[nombre] = meta[nombre]?.type === "datetime" ? `${f} 17:00:00` : f;
    };
    await poner("pesoBruto", datos.pesoBruto);
    ponerFecha("fechaTraslado", datos.fechaTraslado);
    // Los bienes se entregan al transportista el día del traslado.
    ponerFecha("fechaEntregaTransportista", datos.fechaTraslado);
    ponerFecha("fechaEmision", datos.fechaEmision);
    await poner("modalidad", datos.modalidad, true);
    await poner("modoTransporte", datos.modoTransporte, true);
    await poner("vehiculoM1", datos.vehiculoM1);
    await poner("programada", false);
    if (meta.note) {
      if (datos.nota.trim()) valores.note = datos.nota.trim();
      // El módulo de la guía pasa la nota por una expresión regular al generar y
      // falla con «expected string or bytes-like object» si está en False.
      else if (!(await notaDe(e.pickingId))) valores.note = NOTA_VACIA;
    }
    if (datos.modoTransporte !== "Transporte privado" || !datos.vehiculoM1) {
      Object.assign(valores, await valoresDeTransporte(meta, c, datos.transporte));
    }
    if (datos.llegada) Object.assign(valores, await valoresDeLlegada(e.pickingId, datos.llegada, camposDeLlegada(meta, c)));
    await ejecutar("stock.picking", "write", [[e.pickingId], valores]);
    await agregarReferencia(e.pickingId, meta, c, datos.referencia);

    await pulsar("stock.picking", e.pickingId, b.generar, "generar la guía");
  }

  else {
    // Ya hay guía generada pero SUNAT no la aceptó: al reintentar se corrigen las
    // fechas, que es lo que más rechaza (p. ej. sin fecha de entrega al transportista).
    const fechas: Record<string, unknown> = {};
    const fecha = (k: ClaveCampoGuia, f: string) => {
      const nombre = c[k];
      if (nombre && f) fechas[nombre] = meta[nombre]?.type === "datetime" ? `${f} 17:00:00` : f;
    };
    fecha("fechaTraslado", datos.fechaTraslado);
    fecha("fechaEntregaTransportista", datos.fechaTraslado);
    if (Object.keys(fechas).length) await ejecutar("stock.picking", "write", [[e.pickingId], fechas]);
  }

  await enviarASunat(e.pickingId, c);
  return leerGuia(e.pickingId);
}

/** Lo que Odoo guarda en una nota HTML vaciada desde su editor. */
const NOTA_VACIA = "<p><br></p>";

async function notaDe(pickingId: number): Promise<string | null> {
  const [f] = await ejecutar<Fila[]>("stock.picking", "read", [[pickingId]], { fields: ["note"] });
  return texto(f?.note);
}

/** Un registro de otro modelo por lo que se escribe en él (RUC, DNI, placa o nombre). */
async function buscarEn(relacion: string, ...textos: (string | null | undefined)[]): Promise<number | null> {
  for (const t of textos) {
    if (!t?.trim()) continue;
    const r = await ejecutar<[number, string][]>(relacion, "name_search", [t.trim()], { limit: 1 });
    if (r[0]) return r[0][0];
  }
  return null;
}

/**
 * Los campos del transportista, el conductor y el vehículo en la entrega. Si este
 * Odoo los guarda como contactos (`res.partner`), el contacto se busca por su
 * documento y, si no está, se crea. Si son de otro catálogo (vehículos,
 * conductores), se buscan y, si no están, se pide registrarlos en Odoo.
 */
async function valoresDeTransporte(
  meta: Record<string, MetaCampo>,
  c: Partial<Record<ClaveCampoGuia, string>>,
  t: DatosTransporte,
): Promise<Record<string, unknown>> {
  const v: Record<string, unknown> = {};
  const poner = (k: ClaveCampoGuia, valor: string | null | undefined) => {
    if (c[k] && valor?.trim()) v[c[k]!] = valor.trim();
  };

  if (t.transportista) {
    const tr = t.transportista;
    if (!c.transportista && !c.transportistaRuc && !c.transportistaRazon) {
      throw new ErrorOdoo("Este Odoo no tiene los campos del transportista en la entrega. Revisa la configuración (npm run odoo:guia).");
    }
    poner("transportistaRuc", tr.ruc);
    poner("transportistaRazon", tr.razonSocial);
    poner("registroMtc", tr.registroMtc);
    const relacion = c.transportista ? meta[c.transportista]?.relation : undefined;
    if (relacion === "res.partner") {
      const { cliente } = await crearCliente({ nombre: tr.razonSocial, documento: tr.ruc, telefono: null, email: null });
      v[c.transportista!] = cliente.id;
    } else if (relacion) {
      const id = await buscarEn(relacion, tr.ruc, tr.razonSocial);
      if (!id) throw new ErrorOdoo(`El transportista ${tr.razonSocial} (${tr.ruc}) no está registrado en Odoo. Regístralo y vuelve a intentar.`);
      v[c.transportista!] = id;
    }
  }

  if (t.conductor) {
    const co = t.conductor;
    const nombre = `${co.nombres} ${co.apellidos}`.trim();
    if (!c.conductor && !c.conductorDoc && !c.conductorNombres) {
      throw new ErrorOdoo("Este Odoo no tiene los campos del conductor en la entrega. Revisa la configuración (npm run odoo:guia).");
    }
    poner("conductorDoc", co.numero);
    if (c.conductorNombres) v[c.conductorNombres] = c.conductorApellidos ? co.nombres : nombre;
    poner("conductorApellidos", co.apellidos);
    poner("licencia", co.licencia);
    if (c.conductorTipoDoc) v[c.conductorTipoDoc] = await valorPara(meta[c.conductorTipoDoc], co.tipoDocumento === "DNI" ? "DNI" : "Carnet de extranjeria");
    const relacion = c.conductor ? meta[c.conductor]?.relation : undefined;
    if (relacion === "res.partner") {
      const { cliente } = await crearCliente({
        nombre,
        documento: co.tipoDocumento === "DNI" ? co.numero : null,
        telefono: null,
        email: null,
      });
      v[c.conductor!] = cliente.id;
    } else if (relacion) {
      const id = await buscarEn(relacion, co.numero, co.licencia, nombre);
      if (!id) throw new ErrorOdoo(`El conductor ${nombre} no está registrado en Odoo. Regístralo y vuelve a intentar.`);
      v[c.conductor!] = id;
    }
  }

  if (t.placa?.trim()) {
    const placa = t.placa.trim().toUpperCase();
    if (c.placa) v[c.placa] = placa;
    else if (c.vehiculo && meta[c.vehiculo]?.relation) {
      const id = await buscarEn(meta[c.vehiculo].relation!, placa, placa.replace(/-/g, ""));
      if (!id) throw new ErrorOdoo(`El vehículo de placa ${placa} no está registrado en Odoo. Regístralo y vuelve a intentar.`);
      v[c.vehiculo] = id;
    } else {
      throw new ErrorOdoo("Este Odoo no tiene el campo de la placa en la entrega. Revisa la configuración (npm run odoo:guia).");
    }
  }
  return v;
}

/** La línea de «Documento de Referencia» con el comprobante, si no la tiene ya. */
async function agregarReferencia(
  pickingId: number,
  meta: Record<string, MetaCampo>,
  c: Partial<Record<ClaveCampoGuia, string>>,
  referencia: DatosGuia["referencia"],
) {
  const campo = c.referencias;
  const relacion = campo ? meta[campo]?.relation : undefined;
  if (!referencia || !campo || !relacion) return;
  const metaLinea = await metaDe(relacion);
  const cl = camposDeReferencia(metaLinea);
  if (!cl.numero) return;

  const [f] = await ejecutar<Fila[]>("stock.picking", "read", [[pickingId]], { fields: [campo] });
  const ids = Array.isArray(f?.[campo]) ? (f[campo] as number[]) : [];
  if (ids.length) {
    const lineas = await ejecutar<Fila[]>(relacion, "read", [ids], { fields: [cl.numero] });
    if (lineas.some((l) => texto(l[cl.numero!]) === referencia.numero)) return;
  }
  const linea: Record<string, unknown> = { [cl.numero]: referencia.numero };
  if (cl.tipo) linea[cl.tipo] = await valorPara(metaLinea[cl.tipo], referencia.tipo);
  await ejecutar("stock.picking", "write", [[pickingId], { [campo]: [[0, 0, linea]] }]);
}

/** «Enviar a SUNAT»: en la entrega o, si no está ahí, en el registro de la guía. */
async function enviarASunat(pickingId: number, c: Partial<Record<ClaveCampoGuia, string>>) {
  const b = await botones();
  if (b.enviar) return pulsar("stock.picking", pickingId, b.enviar, "enviar la guía a SUNAT");

  const { meta } = await campos();
  const relacion = c.guia ? meta[c.guia]?.relation : undefined;
  if (relacion) {
    const [f] = await ejecutar<Fila[]>("stock.picking", "read", [[pickingId]], { fields: [c.guia!] });
    const guiaId = idDe(f?.[c.guia!]);
    const enGuia = await botones(relacion);
    if (guiaId && enGuia.enviar) return pulsar(relacion, guiaId, enGuia.enviar, "enviar la guía a SUNAT");
  }
  throw new ErrorOdoo("No se encontró el botón «Enviar a SUNAT». Envíala desde Odoo (SUNAT → Guías electrónicas).");
}

/* ── El PDF ───────────────────────────────────────────────────────────────── */

/**
 * El PDF de la guía, el de SUNAT con su QR. Se busca en el registro de la guía y
 * en la entrega; si no está, se pulsa «Generar PDF» y se busca otra vez.
 */
export async function pdfDeGuia(pickingId: number): Promise<{ nombre: string; pdf: Uint8Array }> {
  const { meta, c } = await campos();
  const guia = await leerGuia(pickingId);
  if (!guia.numero) throw new ErrorOdoo("La entrega todavía no tiene guía electrónica.");
  const nombre = guia.numero;

  const relacion = c.guia ? meta[c.guia]?.relation : undefined;
  const buscar = async (conAdjuntos: boolean) => {
    if (relacion) {
      const [f] = await ejecutar<Fila[]>("stock.picking", "read", [[pickingId]], { fields: [c.guia!] });
      const id = idDe(f?.[c.guia!]);
      const pdf = id ? await pdfDeRegistro(relacion, id) : null;
      if (pdf) return pdf;
    }
    if (!conAdjuntos) {
      const binarios = Object.entries(meta).filter(([n, m]) => m.type === "binary" && /pdf/i.test(`${n} ${m.string ?? ""}`));
      if (!binarios.length) return null;
      const [f] = await ejecutar<Fila[]>("stock.picking", "read", [[pickingId]], { fields: binarios.map(([n]) => n) });
      for (const [n] of binarios) {
        if (typeof f?.[n] !== "string" || !f[n]) continue;
        const bytes = new Uint8Array(Buffer.from(f[n] as string, "base64"));
        if (esPdf(bytes)) return bytes;
      }
      return null;
    }
    return pdfDeRegistro("stock.picking", pickingId);
  };

  const ya = await buscar(false);
  if (ya) return { nombre, pdf: ya };

  const b = await botones();
  if (b.pdf) await pulsar("stock.picking", pickingId, b.pdf, "generar el PDF de la guía");
  const generado = await buscar(true);
  if (generado) return { nombre, pdf: generado };
  throw new ErrorOdoo(`Odoo no tiene el PDF de la guía ${nombre}. Pulsa «Generar PDF» en la entrega y vuelve a intentar.`);
}
