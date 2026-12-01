import { Buscador } from "@/lib/busqueda-inteligente";
import { buscarReferencias, type EntradaReferencias } from "@/lib/chat/referencias-servidor";
import { partnerDeCliente, recortar, type OpcionReferencia, type RespuestaReferencias } from "@/lib/chat/referencias";
import { etiquetaVersion, referenciaDe } from "@/lib/cotizaciones";
import { money } from "@/lib/formato";
import { productosPorCodigo } from "@/lib/odoo/catalogos";
import { stockPorCodigo } from "@/lib/odoo/productos";
import type { Perfil } from "@/lib/sesion";
import { cargarAccesorios } from "@/lib/stock-servidor";
import { clienteServidor } from "@/lib/supabase-servidor";

const LIMITE = 20;

async function conStock(opciones: OpcionReferencia[]): Promise<OpcionReferencia[]> {
  const codigos = opciones.flatMap((o) => typeof o.referencia?.datos?.codigo === "string" ? [o.referencia.datos.codigo] : []);
  const cantidades = await stockPorCodigo(codigos).catch(() => new Map<string, number | null>());
  return opciones.map((opcion) => {
    const codigo = opcion.referencia?.datos?.codigo;
    if (typeof codigo !== "string") return opcion;
    const cantidad = cantidades.get(codigo);
    return { ...opcion, stock: cantidad == null ? "desconocido" : cantidad > 0 ? "disponible" : "agotado" };
  });
}

async function buscarAccesorios(q: string): Promise<RespuestaReferencias> {
  const codigos = (await cargarAccesorios()).filter((a) => a.activo).map((a) => a.codigo_odoo);
  const productos = [...(await productosPorCodigo(codigos)).values()];
  const buscador = new Buscador(productos, (p) => ({ nombre: p.nombre, codigo: p.codigo }));
  const elegidos = q ? buscador.buscar(q, { limite: LIMITE }).map((x) => x.item) : productos.slice(0, LIMITE);
  return {
    opciones: await conStock(elegidos.map((p) => ({
      clave: String(p.id),
      etiqueta: p.nombre,
      detalle: p.codigo ?? undefined,
      referencia: { tipo: "accesorio", id: String(p.id), etiqueta: recortar(p.nombre), datos: { codigo: p.codigo, nombre: p.nombre } },
    }))),
    titulo: "Accesorios",
    aviso: null,
  };
}

async function buscarCotizaciones(e: EntradaReferencias): Promise<RespuestaReferencias> {
  const cliente = e.contexto.find((c) => c.tipo === "cliente");
  const partner = cliente ? partnerDeCliente(cliente.id) : null;
  const titulo = cliente ? `Cotizaciones de ${cliente.etiqueta}` : "Cotizaciones";
  if (cliente && !partner) return { opciones: [], titulo, aviso: "El cliente no está vinculado a Odoo." };

  const supabase = await clienteServidor();
  const consulta = () => {
    const base = supabase.from("cotizaciones")
      .select("id, odoo_order_name, cliente_nombre, version, monto_total, creado_en")
      .eq("sincronizacion", "sincronizada")
      .is("error_edicion", null)
      .neq("estado", "reemplazada")
      .order("creado_en", { ascending: false })
      .limit(LIMITE);
    return partner ? base.eq("odoo_partner_id", partner) : base;
  };
  const filtro = e.q.replace(/[%_*\\]/g, "").trim();
  const resultados = filtro
    ? await Promise.all([consulta().ilike("odoo_order_name", `%${filtro}%`), consulta().ilike("cliente_nombre", `%${filtro}%`)])
    : [await consulta()];
  if (resultados.some((r) => r.error)) throw new Error("No se pudieron buscar las cotizaciones.");
  const filas = new Map(resultados.flatMap((r) => r.data ?? []).map((r) => [r.id, r]));
  return {
    titulo,
    aviso: null,
    opciones: [...filas.values()].sort((a, b) => b.creado_en.localeCompare(a.creado_en)).slice(0, LIMITE).map((c) => {
      const etiqueta = [referenciaDe({ id: c.id, odooOrderName: c.odoo_order_name }), etiquetaVersion(c)].filter(Boolean).join(" · ");
      return {
        clave: c.id,
        etiqueta,
        detalle: [c.cliente_nombre, c.monto_total != null ? money(c.monto_total) : null].filter(Boolean).join(" · "),
        referencia: { tipo: "cotizacion", id: c.id, etiqueta, contexto: cliente ? [cliente] : undefined },
      };
    }),
  };
}

export async function buscarReferenciasWhatsApp(perfil: Perfil, e: EntradaReferencias): Promise<RespuestaReferencias> {
  if (e.tipo === "accesorio") return buscarAccesorios(e.q);
  if (e.tipo === "cotizacion") return buscarCotizaciones(e);
  const resultado = await buscarReferencias(perfil, { ...e, whatsapp: true });
  if (e.tipo !== "plancha") return resultado;
  const formatos = resultado.opciones.flatMap((o) => {
    if (o.referencia?.id.startsWith("g:")) return o.navegable ? [{ ...o, referencia: undefined }] : [];
    return [o];
  });
  return { ...resultado, opciones: await conStock(formatos) };
}
