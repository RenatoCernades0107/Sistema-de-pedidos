"use client";

import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AnimatePresence, motion } from "motion/react";
import { Factory, FileText, Loader2, NotebookPen, Package, Scissors, Store } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { subirAdjuntos } from "@/lib/adjuntos-navegador";
import { MAX_ARCHIVOS } from "@/lib/adjuntos";
import { esquemaFormNuevoPedido, FORMATO_DOCUMENTO, pideCuenta } from "@/lib/esquemas";
import { clientePorDefectoNotaVenta } from "@/app/(app)/acciones";
import {
  DESTINOS_COBRO_NOTA,
  ERROR_LIMITE_NOTA_VENTA,
  LIMITE_NOTA_VENTA,
  TIPOS_DOCUMENTO_VENTA,
  type DestinoCobroNota,
  type TipoDocumentoVenta,
} from "@/lib/nota-venta";
import { cuentaPorDefecto, type CuentaCobro } from "@/lib/cuentas-bancarias";
import { SelectorCuentaCobro } from "@/components/selector-cuenta-cobro";
import { hoy } from "@/lib/fecha";
import { DOCUMENTOS, METODOS, PAGOS, PLAZOS, esTerminal, sumarDias, type PlazoCredito } from "@/lib/dominio";
import { fechaCompleta, money, numero } from "@/lib/formato";
import type { LineaGuardada } from "@/lib/cotizaciones";
import type { GrupoPlancha } from "@/lib/cortes/catalogo";
import type { ConfigCortes } from "@/lib/cortes/config";
import {
  actualizarLinea,
  agregarProducto,
  cambiarCantidad,
  esCorte,
  ponerCorte,
  ponerPrecioCorte,
  problemaDeLineas,
  quitarLinea,
  totalReferencial,
  type Linea,
} from "@/lib/lineas-cotizacion";
import type { ClienteOdoo, ContactoOdoo, ProductoOdoo } from "@/lib/odoo/tipos";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { BarraEnvio } from "@/components/ui/barra-envio";
import { CabeceraFormulario } from "@/components/ui/cabecera-formulario";
import { Seccion } from "@/components/ui/seccion";
import { useAvisoSalida } from "@/lib/use-aviso-salida";
import { useBorrador } from "@/lib/use-borrador";
import { useAdjuntosBorrador } from "@/lib/agente-whatsapp/use-adjuntos-borrador";
import { resumenDe, type BorradorAbierto, type DatosBorradorPedido } from "@/lib/borradores";
import { claseEnCurso, type BorradorCorte, type EditorEnCurso } from "@/lib/borradores-editores";
import { useEditoresPendientes } from "@/lib/use-editores-pendientes";
import { EditoresPendientes } from "@/components/borradores/editores-pendientes";
import { ControlesBorradorConversacion, IndicadorBorrador } from "@/components/borradores/lista-borradores";
import { Input } from "@/components/ui/input";
import { Campo, Opciones } from "@/components/ui/campo";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BuscadorCliente } from "@/components/cotizaciones/buscador-cliente";
import { CodigoProducto } from "@/components/cotizaciones/buscador-producto";
import { BarraAgregar } from "@/components/cotizaciones/barra-agregar";
import { lineaParaEnviar } from "@/components/cotizaciones/form-cotizacion";
import { IndicacionesDeLinea, LineasCotizacion } from "@/components/cotizaciones/lineas-cotizacion";
import { tituloCorte } from "@/lib/cortes/guardado";
import { tituloTerminado } from "@/lib/terminados/guardado";
import { CorteGuardadoVista } from "@/components/cortes/corte-guardado";
import { EditorCorte } from "@/components/cortes/editor-corte";
import type { DatosDiseno } from "@/components/terminados/disenador-terminado";
import { useTerminadosCad } from "@/components/terminados/use-terminados-cad";
import { ArchivosDeItem } from "@/components/archivos-de-item";
import { PagosAdicionales } from "@/components/pagos-adicionales";
import { pagosParaEnviar, problemaFilas, sumaFilas, type FilaPago } from "@/lib/pagos-varios";
import type { CatalogoTerminados } from "@/lib/terminados/catalogo";

const esquema = esquemaFormNuevoPedido;

type Campos = z.input<typeof esquema>;

/** Lo que el formulario toma de la cotización de la que sale el pedido. */
export interface DesdeCotizacion {
  id: string;
  /** Como se nombra: la referencia de Odoo (`S04254`). */
  referencia: string;
  cliente: { nombre: string; documento: string | null; telefono: string | null };
  lineas: LineaGuardada[];
  total: number;
  /** Si el total ya es el de Odoo, con impuestos. */
  totalEnOdoo: boolean;
  /** Si se cotizó al crédito, a cuántos días: el pedido arranca así. */
  plazoCredito?: PlazoCredito | null;
}

/** Los campos que pueden fallar, en el orden en que aparecen en pantalla. */
const ORDEN_ERRORES = [
  "ubicacion",
  "departamentoId",
  "numeroDocumento",
  "direccion",
  "fechaPrometida",
  "abono",
  "destinoCobroNota",
  "plazoCredito",
  "notasEntrega",
  "ordenCompra",
] as const;

/** Las dos respuestas a "¿qué área lo atiende?". */
const DESTINOS = [
  { valor: "taller", label: "Taller", icono: Factory, ayuda: "Hay que fabricarlo o cortarlo" },
  { valor: "tienda", label: "Tienda", icono: Store, ayuda: "Se atiende y despacha desde tienda" },
] as const;

/** El ítem de un pedido al que se puede ligar un archivo o escribir indicaciones. */
interface Item {
  /** Lo que identifica al ítem en pantalla: la clave de la línea o su posición. */
  clave: string;
  /** Su posición en el pedido (1 = la primera): lo que se guarda en la base. */
  posicion: number;
  nombre: string;
}

const ID_FORM = "form-nuevo-pedido";

/** Las fechas prometidas de siempre, a un toque. */
const ATAJOS_FECHA = [
  { dias: 0, label: "Hoy" },
  { dias: 1, label: "Mañana" },
  { dias: 3, label: "En 3 días" },
  { dias: 7, label: "En una semana" },
] as const;

const conDiaDeSemana = new Intl.DateTimeFormat("es-PE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

/** `2026-11-14` → "Sábado 14 de noviembre". */
function diaConNombre(iso: string) {
  const texto = conDiaDeSemana.format(new Date(`${iso}T00:00:00Z`));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/**
 * Registrar un pedido. Se arma como una cotización —cliente y productos de
 * Odoo, y cortes a medida— más lo propio del pedido: a dónde va, cuándo y cómo
 * se paga. Al registrarlo, el servidor guarda la cotización, la crea y la
 * confirma en Odoo (que es lo que reserva el stock), y registra el pedido.
 */
export function NuevoPedidoForm({
  catalogo,
  config,
  terminados,
  diseno,
  desdeCotizacion,
  borrador = null,
  enConversacion,
  usuarioBorrador,
  clienteInicial,
  alCrear,
  alDescartar,
  cuentasCobro = [],
}: {
  /** Dónde puede entrar el abono inicial: decide el diario del pago en Odoo. */
  cuentasCobro?: CuentaCobro[];
  catalogo: GrupoPlancha[];
  config: ConfigCortes;
  /** El catálogo de productos terminados. */
  terminados: CatalogoTerminados;
  /** Para diseñar los productos terminados con el motor CAD (la vista de /disenos). */
  diseno: DatosDiseno;
  desdeCotizacion?: DesdeCotizacion;
  /** El borrador que se retoma, incluidos los adjuntos cuando proviene de WhatsApp. */
  borrador?: BorradorAbierto<DatosBorradorPedido> | null;
  enConversacion?: string;
  usuarioBorrador?: string;
  clienteInicial?: ClienteOdoo | null;
  alCrear?: (codigo: string) => void;
  alDescartar?: () => void;
}) {
  const router = useRouter();
  const volverA = desdeCotizacion ? `/cotizaciones/${desdeCotizacion.id}` : "/pedidos";
  const { permisos, registrarPedido, trabajadores, ubigeo, pendiente, pedidos } = useStore();

  const previo = borrador?.datos ?? null;
  const [cliente, setCliente] = useState<ClienteOdoo | null>(previo ? previo.cliente : clienteInicial ?? null);
  const [cargandoClienteVarios, setCargandoClienteVarios] = useState(false);
  const [avisoClienteVarios, setAvisoClienteVarios] = useState(false);
  const [contacto, setContacto] = useState<ContactoOdoo | null>(previo?.contacto ?? null);
  const [lineas, setLineas] = useState<Linea[]>(previo?.lineas ?? []);
  const [corte, setCorte] = useState<{ clave: string | null; borrador?: BorradorCorte } | null>(() =>
    // Si el borrador quedó con un corte a medio armar, el editor vuelve a abrir así.
    previo?.editor?.tipo === "corte" ? { clave: previo.editor.clave, borrador: previo.editor } : null,
  );
  const { editores: editoresPendientes, actualizar: actualizarEditor } = useEditoresPendientes(
    previo?.editoresPendientes ?? (previo?.editor ? [previo.editor] : []),
  );
  const abrirCorte = (clave: string | null) => {
    const borrador = editoresPendientes.find((e): e is BorradorCorte => e.tipo === "corte" && e.clave === clave);
    setCorte({ clave, borrador });
  };
  const [resaltada, setResaltada] = useState<string | null>(null);
  const [errorLineas, setErrorLineas] = useState<string | null>(null);

  const buscadorCliente = useRef<HTMLInputElement>(null);
  const buscadorProducto = useRef<HTMLInputElement>(null);
  const cantidades = useRef(new Map<string, HTMLInputElement>());
  const temporizador = useRef<ReturnType<typeof setTimeout>>(undefined);
  const bloqueTrabajo = useRef<HTMLElement>(null);

  // Los adjuntos de WhatsApp se guardan mientras se prepara el pedido.
  const adjuntos = useAdjuntosBorrador(
    enConversacion && usuarioBorrador ? { conversacionId: enConversacion, usuarioId: usuarioBorrador } : null,
    previo?.archivosWhatsApp,
  );
  const { archivos } = adjuntos;
  /* Las indicaciones de cada ítem para el taller, por su clave. */
  const [indicaciones, setIndicaciones] = useState<Record<string, string>>(previo?.indicaciones ?? {});
  const [conObservaciones, setConObservaciones] = useState(previo?.conObservaciones ?? false);
  const [registrado, setRegistrado] = useState(false);
  const refForm = useRef<HTMLFormElement>(null);
  /* Los controles que no son inputs registrados (botoneras, Select): cuando
     fallan, react-hook-form no sabe llevar el foco hasta ellos. */
  const bloqueDepartamento = useRef<HTMLDivElement>(null);
  const bloquePlazo = useRef<HTMLDivElement>(null);
  const bloqueCobroNota = useRef<HTMLDivElement>(null);
  /* "¿Para dónde va?" es una botonera, no un campo registrado: react-hook-form no
     sabe enfocarla cuando falta, y el error quedaría arriba, fuera de la vista. */
  const bloqueDestino = useRef<HTMLDivElement>(null);

  /* Los pedidos activos de cada responsable del taller: para repartir el trabajo
     sin cargar siempre al mismo. */
  const activosPorResponsable = new Map<string, number>();
  for (const p of pedidos) {
    if (!p.responsableId || esTerminal(p.estado)) continue;
    activosPorResponsable.set(p.responsableId, (activosPorResponsable.get(p.responsableId) ?? 0) + 1);
  }

  const form = useForm<Campos>({
    resolver: zodResolver(esquema),
    mode: "onTouched",
    defaultValues: {
      destino: "local",
      entrega: "tienda",
      // No se presupone: hay que elegir taller o tienda.
      ubicacion: undefined,
      tipoDocumento: "DNI",
      fletePagado: false,
      fechaPrometida: "",
      // Lo cotizado al crédito sigue al crédito, con el mismo plazo.
      ...(desdeCotizacion?.plazoCredito
        ? { tipoPago: "credito" as const, plazoCredito: desdeCotizacion.plazoCredito }
        : { tipoPago: "a_cuenta" as const }),
      metodoPago: "efectivo",
      notasEntrega: "",
      ordenCompra: "",
      observaciones: "",
      // Lo del borrador encima de lo de siempre.
      ...(previo?.campos as Partial<Campos> | undefined),
    },
  });

  /* Los ítems del pedido, tal como se numeran al guardarlo: la posición de cada
     línea es su lugar en la lista más uno. */
  const items: Item[] = desdeCotizacion
    ? desdeCotizacion.lineas.map((l) => ({
        clave: String(l.posicion),
        posicion: l.posicion,
        nombre: l.corte ? tituloCorte(l.corte) : l.terminado ? tituloTerminado(l.terminado) : l.nombre,
      }))
    : lineas.map((l, i) => ({
        clave: l.clave,
        posicion: i + 1,
        nombre: esCorte(l) ? tituloCorte(l) : l.nombre,
      }));

  const tipoDocumentoVenta = form.watch("tipoDocumentoVenta");
  const esNota = tipoDocumentoVenta === "nota_venta";
  const destinoCobroNota = form.watch("destinoCobroNota");
  const metodoPago = form.watch("metodoPago");
  const destino = form.watch("destino");
  const entrega = form.watch("entrega");
  const ubicacion = form.watch("ubicacion");
  const tipoPago = form.watch("tipoPago");
  const tipoDocumento = form.watch("tipoDocumento");
  /* La provincia cuelga del departamento con una FK compuesta en la base, así que
     la lista se recorta al departamento elegido en vez de ser texto libre. */
  const departamentoId = Number(form.watch("departamentoId")) || null;
  const provinciaId = Number(form.watch("provinciaId")) || null;
  const provincias = ubigeo.find((d) => d.id === departamentoId)?.provincias ?? [];
  const distritoId = Number(form.watch("distritoId")) || null;
  const distritos = provincias.find((p) => p.id === provinciaId)?.distritos ?? [];
  const plazoCredito = Number(form.watch("plazoCredito")) || null;
  /* Contado o a cuenta sin cobrar nada ahora: la empresa pide el comprobante
     primero y el pago se registra después. Al crédito no aplica. */
  const cobrarDespues = tipoPago !== "credito" && !!form.watch("cobrarDespues");
  const abono = cobrarDespues ? 0 : Number(form.watch("abono")) || 0;
  const fechaPrometida = form.watch("fechaPrometida");
  const direccion = form.watch("direccion") ?? "";
  const total = desdeCotizacion ? desdeCotizacion.total : totalReferencial(lineas);
  const hoyIso = hoy();

  // P, año y mes: el correlativo lo pone Postgres al registrar.
  const codigoPreview = `P${hoyIso.slice(2, 4)}${hoyIso.slice(5, 7)}-···`;

  const documento = FORMATO_DOCUMENTO[tipoDocumento];

  /** Hay dinero de entrada, así que hay que decir por dónde entró. */
  const cobraAhora = !cobrarDespues && (tipoPago === "contado" || (tipoPago === "a_cuenta" && abono > 0));
  /** Los demás métodos de pago, además del primero. La nota de venta va con uno solo. */
  const filasPago: FilaPago[] = form.watch("pagosAdicionales") ?? [];
  const pagosExtra = !esNota && cobraAhora ? filasPago : [];
  const sumaExtras = sumaFilas(pagosExtra);
  const pagadoAhora = cobraAhora ? (tipoPago === "contado" ? total : abono + sumaExtras) : 0;
  const saldo = Math.max(0, total - pagadoAhora);
  /** Lo que entra por el primer método: al contado, lo que falta del total. */
  const primerMonto = tipoPago === "contado" ? Math.round((total - sumaExtras) * 100) / 100 : abono;

  async function elegirTipoDocumento(tipo: TipoDocumentoVenta) {
    form.setValue("tipoDocumentoVenta", tipo, { shouldDirty: true });
    form.clearErrors();
    if (tipo === "boleta_factura") {
      form.setValue("destinoCobroNota", null);
      return;
    }

    if (!form.getValues("solicitudPos")) form.setValue("solicitudPos", crypto.randomUUID());
    form.setValue("destino", "local");
    if (entrega === "agencia") form.setValue("entrega", "tienda");
    form.setValue("tipoPago", "contado");
    form.setValue("plazoCredito", undefined);
    form.setValue("cobrarDespues", false);
    form.setValue("ordenCompra", "");
    form.setValue("abono", undefined);
    form.setValue("metodoPago", "efectivo");
    form.setValue("cuentaAbono", undefined);
    form.setValue("operacionAbono", undefined);
    form.setValue("pagosAdicionales", []);
    form.setValue("destinoCobroNota", "caja");

    if (desdeCotizacion || cliente || cargandoClienteVarios) return;
    setCargandoClienteVarios(true);
    setAvisoClienteVarios(false);
    try {
      const varios = await clientePorDefectoNotaVenta();
      if (form.getValues("tipoDocumentoVenta") === "nota_venta") {
        setCliente((actual) => actual ?? varios);
        setAvisoClienteVarios(!varios);
      }
    } catch {
      setAvisoClienteVarios(true);
    } finally {
      setCargandoClienteVarios(false);
    }
  }

  const ponerLineas = (siguientes: Linea[]) => {
    setLineas(siguientes);
    setErrorLineas(null);
    // Los archivos de un ítem que se quitó se van con él.
    adjuntos.conservarLineas(new Set(siguientes.map((l) => l.clave)));
  };

  const marcar = (clave: string) => {
    setResaltada(clave);
    clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => setResaltada(null), 1200);
  };

  const terminadosCad = useTerminadosCad({
    lineas,
    alPoner: (siguientes, clave) => {
      ponerLineas(siguientes);
      marcar(clave);
      requestAnimationFrame(() => buscadorProducto.current?.focus());
    },
    catalogo,
    config,
    terminados,
    diseno,
    cliente: cliente?.nombre,
    enlazadas: previo?.disenosDeLinea,
    retomar: previo?.editor?.tipo === "corte" ? null : previo?.editor,
    alCambiarBorrador: (clave, datos) => actualizarEditor("terminado", clave, datos),
    alCompletar: (clave) => actualizarEditor("terminado", clave, null),
    alVolver: () => { void autoguardado.guardarAhora(); },
  });

  const abrirTerminado = (clave: string | null) => {
    const borrador = editoresPendientes.find((e) => e.tipo !== "corte" && e.clave === clave);
    if (borrador && borrador.tipo !== "corte") return terminadosCad.continuar(borrador);
    return clave ? terminadosCad.editar(clave) : terminadosCad.nuevo();
  };
  const continuarEditor = (editor: EditorEnCurso) => {
    if (editor.tipo === "corte") abrirCorte(editor.clave);
    else void terminadosCad.continuar(editor);
  };
  const eliminarEditor = (editor: EditorEnCurso) => {
    const clase = claseEnCurso(editor);
    if (clase) actualizarEditor(clase, editor.clave, null);
  };

  const elegirCliente = (c: ClienteOdoo | null, ct: ContactoOdoo | null = null) => {
    flushSync(() => {
      setCliente(c);
      // El contacto es de una empresa: otro cliente, otro contacto.
      setContacto(ct);
    });
    if (c) buscadorProducto.current?.focus();
  };

  const agregar = (p: ProductoOdoo) => {
    const { lineas: siguientes, clave } = agregarProducto(lineas, p);
    flushSync(() => ponerLineas(siguientes));
    marcar(clave);
    const input = cantidades.current.get(clave);
    input?.focus();
    input?.select();
  };

  const refCantidad = useCallback((clave: string, el: HTMLInputElement | null) => {
    if (el) cantidades.current.set(clave, el);
    else cantidades.current.delete(clave);
  }, []);

  /* Lo que va completo, para marcar cada sección y decir en la barra qué falta. */
  const problemaLineas = desdeCotizacion
    ? null
    : editoresPendientes.length > 0
      ? "Agrega o elimina los borradores de productos."
      : !cliente
        ? "Elige el cliente."
        : (problemaDeLineas(lineas)?.replace("Agrega al menos un producto.", "Agrega al menos un producto o un corte.") ?? null);
  const trabajoListo = !problemaLineas;
  const problemaEntrega = !ubicacion
    ? "Elige el área que atiende el pedido."
    : destino === "provincia" && !departamentoId
      ? "Elige el departamento del envío."
      : destino === "local" && entrega === "domicilio" && !direccion.trim()
        ? "Falta la dirección de entrega."
        : !fechaPrometida
          ? "Pon la fecha prometida."
          : fechaPrometida < hoyIso
            ? "La fecha prometida ya pasó."
            : null;
  const entregaLista = !problemaEntrega;
  const problemaNota = esNota && total > LIMITE_NOTA_VENTA
    ? ERROR_LIMITE_NOTA_VENTA
    : esNota && metodoPago === "yape_plin" && !destinoCobroNota
      ? "Elige si el pago entró a Zarela o Clever."
      : null;
  const problemaPago = problemaNota ??
    (tipoPago === "credito" && !plazoCredito
      ? "Elige el plazo del crédito."
      : tipoPago === "a_cuenta" && abono > total && total > 0
        ? "El abono pasa el total."
        : (problemaFilas(pagosExtra) ??
          (pagosExtra.length && tipoPago === "contado" && total > 0 && sumaExtras >= total
            ? "Los demás métodos de pago tienen que sumar menos que el total."
            : pagosExtra.length && tipoPago === "a_cuenta" && abono + sumaExtras > total && total > 0
              ? "Los abonos pasan el total."
              : null)));
  const pagoListo = !problemaPago;
  const faltante = problemaLineas ?? problemaEntrega ?? problemaPago;

  const resumenBarra =
    tipoPago === "a_cuenta" && abono > 0
      ? [
          { etiqueta: "Total", valor: money(total) },
          { etiqueta: "Abono", valor: money(abono + sumaExtras) },
          { etiqueta: "Saldo", valor: money(saldo) },
        ]
      : [
          { etiqueta: desdeCotizacion ? "Ítems" : lineas.length === 1 ? "Ítem" : "Ítems", valor: String(items.length) },
          { etiqueta: "Total", valor: money(total) },
        ];

  const nombresArchivos = Object.values(archivos).flatMap((a) => a.map((f) => f.name));
  const hayArchivos = nombresArchivos.length > 0;
  useAvisoSalida(!registrado && hayArchivos);

  /* Mientras se llena, los cambios se guardan como borrador;
     solo lo ve quien lo crea. */
  const campos = form.watch();
  const autoguardado = useBorrador({
    tipo: "pedido",
    enConversacion,
    idInicial: borrador?.id ?? null,
    cotizacionId: desdeCotizacion?.id ?? null,
    datos: {
      version: 1,
      cliente,
      contacto,
      lineas,
      campos: campos as Record<string, unknown>,
      indicaciones: Object.fromEntries(Object.entries(indicaciones).filter(([, t]) => t.trim())),
      conObservaciones,
      disenosDeLinea: Object.fromEntries(
        Object.entries(terminadosCad.disenosDeLinea).filter(([clave]) => lineas.some((l) => l.clave === clave)),
      ),
      // Hasta que se adjunte algo, se sigue avisando de los que tenía.
      archivosOmitidos: hayArchivos ? nombresArchivos : (previo?.archivosOmitidos ?? []),
      ...(enConversacion ? { archivosWhatsApp: adjuntos.rutas, archivosOmitidos: [] } : {}),
      editoresPendientes,
    },
    resumen: desdeCotizacion
      ? { cliente: desdeCotizacion.cliente.nombre, productos: desdeCotizacion.lineas.length, total: desdeCotizacion.total }
      : resumenDe(cliente, lineas, editoresPendientes[0]),
    conContenido:
      !!borrador ||
      !!cliente ||
      lineas.length > 0 ||
      hayArchivos ||
      conObservaciones ||
      Object.values(indicaciones).some((t) => t.trim()) ||
      form.formState.isDirty ||
      editoresPendientes.length > 0,
    activo: !registrado,
  });

  if (!permisos.crearPedido || !permisos.gestionarCotizaciones) {
    return (
      <div className="grid min-h-[60vh] place-items-center p-6 text-center">
        <div className="max-w-sm">
          <h1 className="text-lg font-semibold">Solo Administración registra pedidos</h1>
          <p className="text-muted-foreground mt-1.5 text-sm">
            {permisos.nombre} puede mover el estado de un pedido, pero no crearlo.
          </p>
        </div>
      </div>
    );
  }

  /** Lo que falta del cliente y las líneas, que no pasan por react-hook-form. */
  const problemaDeTrabajo = () => problemaLineas;

  const irAlTrabajo = () => {
    bloqueTrabajo.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (!cliente) buscadorCliente.current?.focus({ preventScroll: true });
    else buscadorProducto.current?.focus({ preventScroll: true });
  };

  /** Los archivos de un ítem, al lado de sus indicaciones. */
  const pieArchivos = (clave: string, nombre: string) => (
    <ArchivosDeItem
      nombre={nombre}
      archivos={archivos[clave] ?? []}
      alCambiar={(siguientes) => adjuntos.cambiar(clave, siguientes)}
    />
  );

  const onSubmit = form.handleSubmit(
    async (v) => {
      if (adjuntos.cargando || (esNota && cargandoClienteVarios)) return;
      const problema = problemaDeTrabajo();
      if (problema) {
        setErrorLineas(problema);
        irAlTrabajo();
        return;
      }

      if (problemaNota) return;

      // El abono no puede pasar lo que cuesta el pedido.
      if (v.tipoPago === "a_cuenta" && !v.cobrarDespues && Number(v.abono ?? 0) > total) {
        form.setError("abono", { message: `No puede pasar el total (${money(total)}).` }, { shouldFocus: true });
        return;
      }

      const esProvincia = v.destino === "provincia";
      const solicitudPos = esNota ? v.solicitudPos ?? crypto.randomUUID() : null;
      if (solicitudPos && !v.solicitudPos) form.setValue("solicitudPos", solicitudPos);
      const resultado = await registrarPedido(
        {
          tipoDocumentoVenta: v.tipoDocumentoVenta,
          solicitudPos,
          destinoCobroNota: v.destinoCobroNota ?? null,
          cotizacionId: desdeCotizacion?.id ?? null,
          clienteId: desdeCotizacion ? null : cliente!.id,
          contactoId: desdeCotizacion || !cliente!.esEmpresa ? null : (contacto?.id ?? null),
          lineas: desdeCotizacion ? null : lineas.map(lineaParaEnviar),
          esProvincia,
          entrega: esProvincia ? "agencia" : v.entrega,
          ubicacion: v.ubicacion,
          direccion: v.direccion || null,
          envio: esProvincia
            ? {
                departamentoId: Number(v.departamentoId),
                provinciaId: Number(v.provinciaId) || null,
                distritoId: (Number(v.provinciaId) && Number(v.distritoId)) || null,
                agencia: v.agencia || null,
                personaQueRecoge: v.personaQueRecoge || null,
                tipoDocumento: v.tipoDocumento,
                numeroDocumento: v.numeroDocumento || null,
                telefono: v.telefono || null,
                montoFlete: Number(v.flete ?? 0),
                fletePagado: !!v.fletePagado,
                observacionesEnvio: v.observacionesEnvio || null,
              }
            : null,
          fechaPrometida: v.fechaPrometida,
          tipoPago: v.tipoPago,
          plazoCredito:
            v.tipoPago === "credito" ? ((Number(v.plazoCredito) || null) as PlazoCredito | null) : null,
          // Al crédito no entra nada al registrar, aunque el campo de abono conserve lo
          // que se hubiera tecleado antes de cambiar el tipo de pago.
          cobrarDespues: v.tipoPago !== "credito" && !!v.cobrarDespues,
          abonoInicial: v.tipoPago === "credito" || v.cobrarDespues ? 0 : Number(v.abono ?? 0),
          metodoPago: v.metodoPago,
          cuentaAbono: v.metodoPago === "efectivo" ? null : v.cuentaAbono || null,
          operacionAbono: v.metodoPago === "transferencia" ? v.operacionAbono || null : null,
          pagosAdicionales: pagosParaEnviar(pagosExtra),
          // El responsable es del taller: si lo atiende la tienda, no hay.
          responsableId: v.ubicacion === "taller" ? v.responsableId || null : null,
          notasEntrega: v.notasEntrega || null,
          ordenCompra: v.ordenCompra || null,
          indicacionesLineas: items.flatMap((i) => {
            const texto = (indicaciones[i.clave] ?? "").trim();
            return texto ? [{ posicion: i.posicion, texto }] : [];
          }),
          observaciones: v.observaciones || null,
        },
        desdeCotizacion?.cliente.nombre ?? cliente?.nombre ?? "",
      );
      // El código lo pone Postgres, así que hasta que no conteste no hay a dónde ir.
      if (!resultado.ok || !resultado.codigo) return;
      setRegistrado(true);
      // Ya es un pedido: el borrador sobra.
      await autoguardado.terminar();

      /* Los planos van después del alta y no antes: hasta aquí no había pedido al
         que colgarlos. Si alguno falla, el pedido ya está registrado y se dice
         cuál faltó; perder el alta por un archivo sería mucho peor. */
      const porSubir = items.flatMap((i) =>
        (archivos[i.clave] ?? []).map((archivo) => ({ archivo, lineaPosicion: i.posicion })),
      );
      // De a `MAX_ARCHIVOS`, que es lo que acepta cada subida.
      for (let desde = 0; desde < porSubir.length; desde += MAX_ARCHIVOS) {
        const { errores } = await subirAdjuntos(resultado.codigo, "diseno", porSubir.slice(desde, desde + MAX_ARCHIVOS));
        for (const error of errores) {
          toast.error("El pedido se registró, pero un archivo no subió", { description: error });
        }
      }

      void adjuntos.terminar();
      if (alCrear) alCrear(resultado.codigo);
      else router.push(`/pedidos/${resultado.codigo}`);
    },
    (errores) => {
      const problema = problemaDeTrabajo();
      if (problema) {
        setErrorLineas(problema);
        irAlTrabajo();
        return;
      }
      /* react-hook-form ya llevó el foco al primer input registrado que falló.
         Si lo primero que falta (en el orden de la pantalla) es una botonera o
         un Select, el foco va ahí, que si no queda fuera de la vista. */
      const primero = ORDEN_ERRORES.find((campo) => errores[campo]);
      const bloque =
        primero === "ubicacion"
          ? bloqueDestino.current
          : primero === "departamentoId"
            ? bloqueDepartamento.current
            : primero === "plazoCredito"
              ? bloquePlazo.current
              : primero === "destinoCobroNota"
                ? bloqueCobroNota.current
                : null;
      if (!bloque) return;
      bloque.scrollIntoView({ behavior: "smooth", block: "center" });
      bloque.querySelector<HTMLElement>("button, [role=combobox]")?.focus({ preventScroll: true });
    },
  );

  return (
    <div className="px-4 py-5 md:px-6 md:py-6">
      <CabeceraFormulario
        volverA={enConversacion ? null : volverA}
        volverTexto={desdeCotizacion ? `Volver a ${desdeCotizacion.referencia}` : "Pedidos"}
        eyebrow={
          desdeCotizacion && (
            <>
              <FileText className="size-3" />
              Desde la cotización {desdeCotizacion.referencia}
            </>
          )
        }
        titulo="Nuevo pedido"
        subtitulo={tipoDocumentoVenta ? TIPOS_DOCUMENTO_VENTA[tipoDocumentoVenta] : undefined}
        lateral={
          <div className="text-right">
            {alDescartar
              ? <ControlesBorradorConversacion borrador={autoguardado} alDescartar={() => { void adjuntos.terminar(); alDescartar(); }} />
              : <IndicadorBorrador estado={autoguardado.estado} />}
            <p className="eyebrow">Código que se generará</p>
            <p className="tnum mt-1 inline-block bg-brand-soft text-brand-foreground rounded-md px-2 py-0.5 text-sm font-semibold">
              {codigoPreview}
            </p>
          </div>
        }
      />

      {adjuntos.cargando && <p role="status" className="text-muted-foreground mb-3 text-sm">Recuperando los archivos del borrador…</p>}
      {adjuntos.faltantes.length > 0 && (
        <p role="alert" className="text-destructive mb-3 text-sm">Vuelve a adjuntar {adjuntos.faltantes.join(", ")} antes de registrar el pedido.</p>
      )}
      {(previo?.archivosOmitidos.length ?? 0) > 0 && !hayArchivos && (
        <p
          role="alert"
          className="mb-4 max-w-3xl rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm"
          data-testid="aviso-archivos-borrador"
        >
          Este borrador tenía {previo!.archivosOmitidos.length === 1 ? "un archivo adjunto" : `${previo!.archivosOmitidos.length} archivos adjuntos`}{" "}
          ({previo!.archivosOmitidos.join(", ")}). Los archivos no se guardan en el borrador: vuelve a adjuntarlos.
        </p>
      )}

      {!registrado && (
        <div className="bg-card mb-4 max-w-3xl rounded-xl border p-4">
          <Campo grupo label="Tipo de documento" requerido>
            <Opciones
              valores={tipoDocumentoVenta ? [tipoDocumentoVenta] : []}
              onToggle={(tipo) => {
                if (tipo !== tipoDocumentoVenta) void elegirTipoDocumento(tipo as TipoDocumentoVenta);
              }}
              opciones={Object.entries(TIPOS_DOCUMENTO_VENTA).map(([valor, label]) => ({ valor, label }))}
            />
          </Campo>
        </div>
      )}

      {tipoDocumentoVenta && <>
      <form
        id={ID_FORM}
        ref={refForm}
        onSubmit={onSubmit}
        noValidate
        className="flex max-w-3xl flex-col gap-4"
        onKeyDown={(e) => {
          // Ctrl/⌘ + Enter registra desde cualquier campo, como en la cotización.
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            refForm.current?.requestSubmit();
            return;
          }
          // Enter en un buscador o en una cantidad no envía el pedido.
          if (e.key === "Enter" && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLButtonElement)) {
            e.preventDefault();
          }
        }}
      >
        <Seccion n={1} titulo="Cliente y productos" refSeccion={bloqueTrabajo} completa={trabajoListo}>
          {desdeCotizacion ? (
            <DeLaCotizacion
              d={desdeCotizacion}
              indicaciones={indicaciones}
              alCambiarIndicaciones={(clave, texto) => setIndicaciones((previas) => ({ ...previas, [clave]: texto }))}
              pieExtra={pieArchivos}
            />
          ) : (
            <>
              {esNota && cargandoClienteVarios && <p role="status" className="text-muted-foreground text-sm">Buscando Cliente Varios en Odoo…</p>}
              {esNota && avisoClienteVarios && !cliente && (
                <p role="alert" className="text-muted-foreground text-sm">No se pudo seleccionar Cliente Varios. Elige el cliente en el buscador.</p>
              )}
              <BuscadorCliente
                cliente={cliente}
                alElegir={elegirCliente}
                contacto={contacto}
                alElegirContacto={setContacto}
                inputRef={buscadorCliente}
              />
              <BarraAgregar
                alAgregar={agregar}
                inputRef={buscadorProducto}
                catalogo={catalogo}
                acciones={
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 gap-1.5"
                      onClick={() => abrirCorte(null)}
                      disabled={catalogo.length === 0}
                      title={catalogo.length === 0 ? "No hay planchas en el catálogo" : undefined}
                    >
                      <Scissors />
                      Corte a medida
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 gap-1.5"
                      onClick={() => void abrirTerminado(null)}
                      disabled={terminadosCad.abriendo}
                    >
                      {terminadosCad.abriendo ? <Loader2 className="animate-spin" /> : <Package />}
                      Producto terminado
                    </Button>
                  </>
                }
              />
              <EditoresPendientes
                editores={editoresPendientes}
                alContinuar={continuarEditor}
                alEliminar={eliminarEditor}
                abriendo={terminadosCad.abriendo}
              />
              <LineasCotizacion
                lineas={lineas}
                resaltada={resaltada}
                refCantidad={refCantidad}
                alCambiar={(clave, cambios) => ponerLineas(actualizarLinea(lineas, clave, cambios))}
                alCambiarCantidad={(clave, delta) => ponerLineas(cambiarCantidad(lineas, clave, delta))}
                alQuitar={(clave) => {
                  ponerLineas(quitarLinea(lineas, clave));
                  buscadorProducto.current?.focus();
                }}
                alEditarCorte={abrirCorte}
                alCambiarPrecioCorte={(clave, precio) => ponerLineas(ponerPrecioCorte(lineas, clave, precio))}
                descuentoMaxPct={config.cobro.descuentoMaxPct}
                alEditarTerminado={(clave) => void abrirTerminado(clave)}
                alTerminar={() => buscadorProducto.current?.focus()}
                indicaciones={indicaciones}
                alCambiarIndicaciones={(clave, texto) => setIndicaciones((previas) => ({ ...previas, [clave]: texto }))}
                pieExtra={pieArchivos}
              />
            </>
          )}
          {errorLineas && (
            <p role="alert" className="text-destructive text-sm">
              {errorLineas}
            </p>
          )}
        </Seccion>

        <Seccion n={2} titulo="Entrega" completa={entregaLista}>
          <div ref={bloqueDestino} className="scroll-mt-24">
            <Campo
              grupo
              label="Área que lo atiende"
              requerido
              ayuda="Decide si aparece en la vista del taller o en la de la tienda."
              error={form.formState.errors.ubicacion?.message}
            >
              <div className="grid gap-2 sm:grid-cols-2">
                {DESTINOS.map(({ valor, label, icono: Icono, ayuda }) => {
                  const activo = ubicacion === valor;
                  return (
                    <button
                      key={valor}
                      type="button"
                      aria-pressed={activo}
                      onClick={() => {
                        form.setValue("ubicacion", valor, { shouldValidate: true });
                        if (valor !== "taller") form.setValue("responsableId", undefined);
                      }}
                      className={cn(
                        "flex items-center gap-3 rounded-lg border p-3 text-left transition-colors",
                        "focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none",
                        activo
                          ? "border-primary bg-primary/[0.07] ring-primary ring-1"
                          : "bg-card hover:border-primary/40 hover:bg-primary/[0.03]",
                        form.formState.errors.ubicacion && !activo && "border-destructive/50",
                      )}
                    >
                      <span
                        className={cn(
                          "grid size-9 shrink-0 place-items-center rounded-md transition-colors",
                          activo ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                        )}
                      >
                        <Icono className="size-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{label}</span>
                        <span className="text-muted-foreground block text-xs">{ayuda}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </Campo>
          </div>

          <AnimatePresence initial={false}>
            {ubicacion === "taller" && (
              <Condicional key="responsable" titulo="Porque lo atiende el taller">
                <Campo
                  label="Responsable en taller"
                  ayuda="Junto a cada nombre, los pedidos activos que ya tiene a su cargo. Logística o Administración lo pueden asignar después."
                >
                  <Select
                    value={form.watch("responsableId") ?? "sin"}
                    onValueChange={(v) => v && form.setValue("responsableId", v === "sin" ? undefined : v)}
                  >
                    <SelectTrigger className="bg-card w-full max-w-72">
                      <SelectValue>
                        {(() => {
                          const t = trabajadores.find((t) => t.id === form.watch("responsableId"));
                          return t ? `${t.nombre} (${activosTexto(activosPorResponsable.get(t.id) ?? 0)})` : "Sin asignar todavía";
                        })()}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sin">Sin asignar todavía</SelectItem>
                      {trabajadores.map((t) => {
                        const activos = activosPorResponsable.get(t.id) ?? 0;
                        return (
                          <SelectItem key={t.id} value={t.id}>
                            <span className="flex w-full items-center justify-between gap-3">
                              <span>{t.nombre}</span>
                              <span
                                className={cn(
                                  "tnum rounded-full px-1.5 py-px text-2xs font-medium",
                                  activos === 0 ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary",
                                )}
                              >
                                {activosTexto(activos)}
                              </span>
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </Campo>
              </Condicional>
            )}
          </AnimatePresence>

          {!esNota && <Campo grupo label="Destino del envío" requerido>
            <Opciones
              valores={[destino]}
              onToggle={(v) => {
                form.setValue("destino", v as Campos["destino"]);
                form.setValue("entrega", v === "provincia" ? "agencia" : "tienda");
              }}
              opciones={[
                { valor: "local", label: "Lima" },
                { valor: "provincia", label: "Envío a provincia" },
              ]}
            />
          </Campo>}

          {/* Sin mode="wait": si el bloque saliente no completa su exit, el entrante
              nunca llega a montarse y el formulario se queda sin los campos de envío. */}
          <AnimatePresence initial={false}>
            {destino === "provincia" ? (
              <Condicional key="prov" titulo="Datos del envío a provincia">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div ref={bloqueDepartamento} className="scroll-mt-24">
                    <Campo
                      label="Departamento"
                      requerido
                      error={form.formState.errors.departamentoId?.message}
                    >
                      <Select
                        value={departamentoId ? String(departamentoId) : ""}
                        onValueChange={(v) => {
                          if (!v) return;
                          form.setValue("departamentoId", Number(v), { shouldValidate: true });
                          // Cambiar de departamento invalida la provincia y el distrito anteriores.
                          form.setValue("provinciaId", undefined);
                          form.setValue("distritoId", undefined);
                        }}
                      >
                        <SelectTrigger className="w-full" aria-invalid={!!form.formState.errors.departamentoId}>
                          <SelectValue>
                            {ubigeo.find((d) => d.id === departamentoId)?.nombre ?? "Selecciona…"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {ubigeo.map((d) => (
                            <SelectItem key={d.id} value={String(d.id)}>
                              {d.nombre}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Campo>
                  </div>
                  <Campo label="Provincia">
                    <Select
                      value={provinciaId ? String(provinciaId) : ""}
                      disabled={!departamentoId}
                      onValueChange={(v) => {
                        if (!v) return;
                        form.setValue("provinciaId", Number(v));
                        form.setValue("distritoId", undefined);
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue>
                          {provincias.find((x) => x.id === provinciaId)?.nombre ??
                            (departamentoId ? "Selecciona…" : "Elige el departamento")}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {provincias.map((x) => (
                          <SelectItem key={x.id} value={String(x.id)}>
                            {x.nombre}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Campo>
                  <Campo label="Distrito (opcional)">
                    <Select
                      value={distritoId ? String(distritoId) : ""}
                      disabled={!provinciaId}
                      onValueChange={(v) => form.setValue("distritoId", v ? Number(v) : undefined)}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue>
                          {distritos.find((x) => x.id === distritoId)?.nombre ??
                            (provinciaId ? "Selecciona…" : "Elige la provincia")}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {distritos.map((x) => (
                          <SelectItem key={x.id} value={String(x.id)}>
                            {x.nombre}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Campo>
                </div>
                <Campo label="Nombre de la agencia">
                  <Input
                    placeholder="Ej. Shalom - Trujillo Centro"
                    {...form.register("agencia")}
                  />
                </Campo>
                <Campo label="Persona que recoge">
                  <Input placeholder="Nombre completo" {...form.register("personaQueRecoge")} />
                </Campo>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Campo label="Tipo de documento">
                    <Select
                      value={tipoDocumento}
                      onValueChange={(v) => {
                        if (!v) return;
                        form.setValue("tipoDocumento", v as Campos["tipoDocumento"]);
                        form.clearErrors("numeroDocumento");
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue>{DOCUMENTOS[tipoDocumento]}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(DOCUMENTOS).map(([v, l]) => (
                          <SelectItem key={v} value={v}>
                            {l}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Campo>
                  <Campo
                    label="Número de documento del que recoge"
                    ayuda={documento.ayuda}
                    error={form.formState.errors.numeroDocumento?.message}
                  >
                    <Input
                      inputMode={tipoDocumento === "DNI" ? "numeric" : "text"}
                      maxLength={documento.largo}
                      className="tnum"
                      aria-invalid={!!form.formState.errors.numeroDocumento}
                      {...form.register("numeroDocumento")}
                    />
                  </Campo>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Campo label="Teléfono">
                    <Input
                      inputMode="tel"
                      placeholder="9XX XXX XXX"
                      {...form.register("telefono")}
                    />
                  </Campo>
                  <Campo label="Monto del flete">
                    <ConSoles>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="0.00"
                        className="tnum pl-8"
                        {...form.register("flete")}
                      />
                    </ConSoles>
                  </Campo>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Campo grupo label="Estado del flete">
                    <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                      <Checkbox
                        checked={!!form.watch("fletePagado")}
                        onCheckedChange={(v) => form.setValue("fletePagado", v === true)}
                      />
                      El flete ya está pagado
                    </label>
                  </Campo>
                  <Campo label="Observaciones del envío" ayuda="Indicaciones para la agencia.">
                    <Input
                      placeholder="Ej. avisar una hora antes"
                      {...form.register("observacionesEnvio")}
                    />
                  </Campo>
                </div>
              </Condicional>
            ) : (
              <motion.div
                key="local"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18 }}
                className="flex flex-col gap-4 overflow-hidden"
              >
                <Campo grupo label="Cómo se entrega" requerido>
                  <Opciones
                    valores={[entrega]}
                    onToggle={(v) => form.setValue("entrega", v as Campos["entrega"])}
                    opciones={[
                      { valor: "tienda", label: "Recoge en tienda" },
                      { valor: "taller", label: "Recoge en taller" },
                      { valor: "domicilio", label: "A domicilio" },
                    ]}
                  />
                </Campo>
                {entrega === "domicilio" && (
                  <Condicional titulo="Porque es a domicilio">
                    <Campo
                      label="Dirección de entrega"
                      requerido
                      error={form.formState.errors.direccion?.message}
                    >
                      <Input
                        placeholder="Calle, número, distrito"
                        aria-invalid={!!form.formState.errors.direccion}
                        {...form.register("direccion")}
                      />
                    </Campo>
                  </Condicional>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <Campo
            label="Fecha prometida"
            requerido
            ayuda={
              fechaPrometida && fechaPrometida >= hoyIso
                ? `${diaConNombre(fechaPrometida)}. El taller ordena su trabajo por esta fecha.`
                : "El taller ordena su trabajo por esta fecha."
            }
            error={form.formState.errors.fechaPrometida?.message}
          >
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="date"
                min={hoyIso}
                className="tnum w-44"
                aria-invalid={!!form.formState.errors.fechaPrometida}
                {...form.register("fechaPrometida")}
              />
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Atajos de fecha">
                {ATAJOS_FECHA.map(({ dias, label }) => {
                  const valor = sumarDias(hoyIso, dias);
                  const activo = fechaPrometida === valor;
                  return (
                    <button
                      key={dias}
                      type="button"
                      aria-pressed={activo}
                      onClick={() => form.setValue("fechaPrometida", valor, { shouldValidate: true, shouldTouch: true })}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs transition-colors",
                        "focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none",
                        activo
                          ? "border-primary bg-primary text-primary-foreground font-medium"
                          : "bg-card text-foreground/80 hover:border-primary/40 hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </Campo>

          <Campo
            label="Notas de la entrega"
            ayuda="Opcional. Quién lo entrega y cómo se entrega."
            error={form.formState.errors.notasEntrega?.message}
          >
            <Textarea
              rows={2}
              placeholder="Ej. lo lleva Juan en la movilidad; entregar en recepción con guía"
              {...form.register("notasEntrega")}
            />
          </Campo>

          {conObservaciones ? (
            <Campo
              label="Observaciones internas"
              ayuda="Notas e incidencias del pedido para la oficina; no son instrucciones de producción."
            >
              <Textarea
                rows={2}
                autoFocus={!form.getValues("observaciones")}
                placeholder="Ej. el cliente pasa a revisar la muestra el lunes"
                {...form.register("observaciones")}
              />
            </Campo>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="text-muted-foreground -ml-2 gap-1 self-start"
              onClick={() => setConObservaciones(true)}
            >
              <NotebookPen />
              Agregar observación interna
            </Button>
          )}
        </Seccion>

        <Seccion n={3} titulo="Pago" completa={pagoListo}>
          {esNota && (
            <p className="text-muted-foreground text-sm">Pago al contado. Máximo {money(LIMITE_NOTA_VENTA)}.</p>
          )}
          {problemaNota && <p role="alert" className="text-destructive text-sm">{problemaNota}</p>}
          {!esNota && <Campo grupo label="Tipo de pago" requerido>
            <Opciones
              valores={[tipoPago]}
              onToggle={(v) => form.setValue("tipoPago", v as Campos["tipoPago"])}
              opciones={Object.entries(PAGOS).map(([valor, label]) => ({ valor, label }))}
            />
          </Campo>}

          {!esNota && tipoPago !== "credito" && (
            <label className="flex cursor-pointer items-start gap-2.5 text-sm">
              <Checkbox
                className="mt-0.5"
                checked={cobrarDespues}
                onCheckedChange={(v) => form.setValue("cobrarDespues", v === true)}
              />
              <span>
                Cobrar después
                <span className="text-muted-foreground block text-xs">
                  El cliente pide el comprobante antes de pagar. No se registra ningún pago ahora: se anota después con
                  “Registrar abono”.
                </span>
              </span>
            </label>
          )}

          <div className="bg-muted/60 grid gap-4 rounded-lg border p-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-medium">Total</p>
              <p className="tnum flex h-9 items-center text-lg font-semibold" data-testid="total-pedido">
                {money(total)}
              </p>
              {desdeCotizacion?.totalEnOdoo && (
                <p className="text-muted-foreground text-xs">El de la cotización en Odoo.</p>
              )}
            </div>

            {/* El abono inicial solo tiene sentido a cuenta: al contado se cobra
                el total y al crédito no entra nada todavía. */}
            {tipoPago === "a_cuenta" && !cobrarDespues && (
              <>
                <Campo
                  label="Abono inicial"
                  ayuda="Opcional."
                  error={form.formState.errors.abono?.message}
                >
                  <ConSoles>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="0.00"
                      className="tnum bg-card pl-8"
                      aria-invalid={!!form.formState.errors.abono}
                      {...form.register("abono")}
                    />
                  </ConSoles>
                </Campo>
                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium">Saldo</p>
                  <p
                    className={cn(
                      "tnum flex h-9 items-center text-lg font-semibold",
                      saldo > 0 ? "text-saldo-alerta" : "text-st-entregado",
                    )}
                    data-testid="saldo-pedido"
                  >
                    {money(saldo)}
                  </p>
                  <p className="text-muted-foreground text-xs">Lo que queda por cobrar.</p>
                </div>
              </>
            )}
          </div>

          {tipoPago === "contado" && !cobrarDespues && (
            <p className="text-muted-foreground text-xs">
              Al contado el pedido se registra pagado: el abono por el total queda hecho y el
              saldo empieza en cero.
            </p>
          )}
          {cobrarDespues && (
            <p className="text-muted-foreground text-xs">
              El pedido se registra sin pagos y el saldo es el total ({money(total)}). Emite el comprobante y, cuando el
              cliente pague, registra el abono (con su número de operación si es transferencia).
            </p>
          )}

          {tipoPago === "credito" && (
            <div ref={bloquePlazo} className="scroll-mt-24">
              <Campo
                grupo
                label="Plazo del crédito"
                requerido
                ayuda={
                  plazoCredito
                    ? `Vence el ${fechaCompleta(sumarDias(hoyIso, plazoCredito))}, contado desde hoy.`
                    : "Días desde el registro del pedido."
                }
                error={form.formState.errors.plazoCredito?.message}
              >
                <Opciones
                  valores={plazoCredito ? [String(plazoCredito)] : []}
                  onToggle={(v) => form.setValue("plazoCredito", Number(v), { shouldValidate: true })}
                  opciones={PLAZOS.map((d) => ({
                    valor: String(d),
                    label: d === 1 ? "1 día" : `${d} días`,
                  }))}
                />
              </Campo>
            </div>
          )}

          {cobraAhora && (
            <Campo
              label={pagosExtra.length ? "Método 1" : "Método de pago"}
              ayuda={
                tipoPago === "contado"
                  ? pagosExtra.length
                    ? `Por dónde entra el resto: ${money(Math.max(0, primerMonto))}.`
                    : `Por dónde entran los ${money(total)}.`
                  : `Por dónde entra el abono de ${money(abono)}.`
              }
            >
              <Select
                value={form.watch("metodoPago")}
                onValueChange={(v) => {
                  if (!v) return;
                  form.setValue("metodoPago", v as Campos["metodoPago"]);
                  if (esNota) {
                    form.setValue("destinoCobroNota", v === "efectivo" ? "caja" : null);
                    form.clearErrors("destinoCobroNota");
                    return;
                  }
                  // Yape / Plin trae su cuenta; al cambiar de método, la de antes no vale.
                  form.setValue("cuentaAbono", cuentaPorDefecto(cuentasCobro, v) ?? undefined, {
                    shouldValidate: form.formState.isSubmitted,
                  });
                }}
              >
                <SelectTrigger className="w-full max-w-64">
                  <SelectValue>{esNota && metodoPago === "efectivo" ? "Efectivo · Caja" : METODOS[metodoPago]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(METODOS)
                    .filter(([v]) => !esNota || v === "efectivo" || v === "yape_plin")
                    .map(([v, l]) => (
                      <SelectItem key={v} value={v}>
                        {esNota && v === "efectivo" ? "Efectivo · Caja" : l}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </Campo>
          )}
          {esNota && metodoPago === "yape_plin" && (
            <div ref={bloqueCobroNota} className="scroll-mt-24">
              <Campo grupo label="Destino del cobro" requerido error={form.formState.errors.destinoCobroNota?.message}>
                <Opciones
                  valores={destinoCobroNota ? [destinoCobroNota] : []}
                  onToggle={(valor) => form.setValue("destinoCobroNota", valor as DestinoCobroNota, { shouldValidate: true })}
                  opciones={[
                    { valor: "zarela", label: DESTINOS_COBRO_NOTA.zarela },
                    { valor: "clever", label: DESTINOS_COBRO_NOTA.clever },
                  ]}
                />
              </Campo>
            </div>
          )}
          {!esNota && cobraAhora && metodoPago !== "efectivo" && (
            <div className="max-w-md">
              <SelectorCuentaCobro
                cuentas={cuentasCobro}
                valor={form.watch("cuentaAbono") || null}
                onChange={(id) => form.setValue("cuentaAbono", id ?? undefined, { shouldValidate: true })}
                error={form.formState.errors.cuentaAbono?.message}
                opcional={!pideCuenta(form.watch("metodoPago"))}
              />
            </div>
          )}
          {cobraAhora && form.watch("metodoPago") === "transferencia" && (
            <div className="max-w-md">
              <Campo
                label="N.º de operación o referencia"
                ayuda="Opcional. Si el banco no da número (BBVA), escribe el banco."
                error={form.formState.errors.operacionAbono?.message}
              >
                <Input
                  type="text"
                  maxLength={40}
                  autoComplete="off"
                  placeholder="Ej. 123456 o BBVA"
                  className="bg-card"
                  aria-invalid={!!form.formState.errors.operacionAbono}
                  {...form.register("operacionAbono")}
                />
              </Campo>
            </div>
          )}
          {!esNota && cobraAhora && (
            <div className="max-w-2xl">
              <PagosAdicionales
                filas={filasPago}
                onChange={(filas) => form.setValue("pagosAdicionales", filas, { shouldDirty: true })}
                cuentas={cuentasCobro}
              />
              {pagosExtra.length > 0 && (
                <p className="text-muted-foreground mt-2 text-xs" data-testid="resumen-metodos">
                  {tipoPago === "contado"
                    ? `Método 1: ${money(Math.max(0, primerMonto))} · otros: ${money(sumaExtras)} · total ${money(total)}.`
                    : `Abonos: ${money(abono + sumaExtras)} · saldo ${money(saldo)}.`}{" "}
                  Cada método sale en las observaciones de la factura.
                </p>
              )}
            </div>
          )}
          {!esNota && <div className="max-w-md">
            <Campo
              label="Orden de compra"
              ayuda="Opcional. Si el cliente mandó su orden de compra, su número sale en la factura."
              error={form.formState.errors.ordenCompra?.message}
            >
              <Input
                type="text"
                maxLength={60}
                autoComplete="off"
                placeholder="Ej. OC-4500012345"
                className="bg-card"
                aria-invalid={!!form.formState.errors.ordenCompra}
                {...form.register("ordenCompra")}
              />
            </Campo>
          </div>}
        </Seccion>

      </form>

      <BarraEnvio
        form={ID_FORM}
        resumen={resumenBarra}
        problema={faltante}
        texto={esNota ? "Registrar nota de venta" : "Registrar pedido"}
        textoPendiente="Registrando en Odoo…"
        pendiente={form.formState.isSubmitting || pendiente || adjuntos.cargando || (esNota && cargandoClienteVarios)}
      />
      </>}

      {tipoDocumentoVenta && corte && (
        <EditorCorte
          catalogo={catalogo}
          config={config}
          inicial={lineas.filter(esCorte).find((l) => l.clave === corte.clave) ?? null}
          borrador={corte.borrador}
          alCambiarBorrador={(borrador) => actualizarEditor("corte", corte.clave, borrador)}
          alCerrar={() => {
            setCorte(null);
            void autoguardado.guardarAhora();
          }}
          alGuardar={(nuevo) => {
            const { lineas: siguientes, clave } = ponerCorte(lineas, nuevo);
            ponerLineas(siguientes);
            actualizarEditor("corte", corte.clave, null);
            setCorte(null);
            marcar(clave);
            requestAnimationFrame(() => buscadorProducto.current?.focus());
          }}
        />
      )}

      {tipoDocumentoVenta && terminadosCad.editores}
    </div>
  );
}

/** Lo que viene de la cotización: no se edita aquí; para cambiarlo, otra cotización. */
function DeLaCotizacion({
  d,
  indicaciones,
  alCambiarIndicaciones,
  pieExtra,
}: {
  d: DesdeCotizacion;
  indicaciones: Record<string, string>;
  alCambiarIndicaciones: (clave: string, texto: string) => void;
  pieExtra: (clave: string, nombre: string) => React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="bg-muted/40 rounded-lg border px-3 py-2.5">
        <p className="text-sm font-medium">{d.cliente.nombre}</p>
        <p className="text-muted-foreground tnum mt-0.5 flex flex-wrap gap-x-3 text-xs">
          {d.cliente.documento && <span>{d.cliente.documento}</span>}
          {d.cliente.telefono && <span>{d.cliente.telefono}</span>}
        </p>
      </div>
      <ul className="divide-y rounded-lg border" aria-label="Productos de la cotización">
        {d.lineas.map((l) =>
          l.corte ? (
            <li key={l.posicion} className="px-3 py-3">
              <CorteGuardadoVista corte={l.corte} conPrecios={false} />
              <p className="tnum mt-2 text-right text-sm font-medium">{money(l.importe)}</p>
              <div className="flex flex-wrap items-start gap-x-1">
                <IndicacionesDeLinea
                  nombre={tituloCorte(l.corte)}
                  valor={indicaciones[String(l.posicion)] ?? ""}
                  alCambiar={(texto) => alCambiarIndicaciones(String(l.posicion), texto)}
                />
                {pieExtra(String(l.posicion), tituloCorte(l.corte))}
              </div>
            </li>
          ) : (
            <li key={l.posicion} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  {l.codigo && <CodigoProducto codigo={l.codigo} />}
                  <span className="font-medium">{l.nombre}</span>
                </p>
                {l.descripcion && <p className="text-muted-foreground mt-1 text-xs">{l.descripcion}</p>}
              </div>
              <p className="tnum text-muted-foreground text-sm">
                {numero(l.cantidad)} × {money(l.precioUnitario)}
              </p>
              <p className="tnum w-24 text-right text-sm font-medium">{money(l.importe)}</p>
              <div className="flex basis-full flex-wrap items-start gap-x-1">
                <IndicacionesDeLinea
                  nombre={l.nombre}
                  valor={indicaciones[String(l.posicion)] ?? ""}
                  alCambiar={(texto) => alCambiarIndicaciones(String(l.posicion), texto)}
                />
                {pieExtra(String(l.posicion), l.nombre)}
              </div>
            </li>
          ),
        )}
      </ul>
      <p className="text-muted-foreground text-xs">
        Lo cotizado no se cambia aquí: si algo cambió, haz una cotización nueva.
      </p>
    </div>
  );
}

/* ── Piezas del formulario ── */

/** 0 → "sin pedidos activos", 1 → "1 activo", 3 → "3 activos". */
function activosTexto(n: number) {
  return n === 0 ? "sin pedidos activos" : n === 1 ? "1 activo" : `${n} activos`;
}

/** Un campo de dinero con el "S/" delante, como el precio de las líneas. */
function ConSoles({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative">
      <span className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm">
        S/
      </span>
      {children}
    </div>
  );
}

function Condicional({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.18 }}
      className="overflow-hidden"
    >
      <div className="border-brand/60 bg-brand/[0.06] flex flex-col gap-4 rounded-r-lg border-l-2 p-3">
        <p className="eyebrow">{titulo}</p>
        {children}
      </div>
    </motion.div>
  );
}
