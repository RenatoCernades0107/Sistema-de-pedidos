"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, FileCheck2, FileQuestion, FileText, Loader2, ShoppingBag, X } from "lucide-react";
import type { ArchivoReferencia, LineaCarrito, Material } from "@/lib/dominio/tipos";
import { analizarDxf } from "@/lib/archivos/dxf";
import { analizarSvg } from "@/lib/archivos/svg";
import { ETIQUETA_UNIDAD, MM_POR_UNIDAD, type AnalisisVectorial, type UnidadDiseno } from "@/lib/archivos/tipos";
import { precioCorte, REGLAS_LASER } from "@/lib/precios/simulado/laser";
import { agregarLinea, fijarBorradorCotizacion, nuevoId } from "@/lib/carrito/carrito";
import { soles } from "@/lib/formato";
import { Boton } from "@/components/ui/boton";
import { AreaTexto, Campo, Entrada, Selector } from "@/components/ui/campos";
import { ControlChips, ControlColor, ControlNumero } from "@/components/configurador/controles";
import { SelloDemo } from "@/components/marca/demo";
import { ZonaArchivos } from "./zona-archivos";
import { useCotizacionServidor } from "@/lib/laser/usar-cotizacion";
import { medidasDeArchivo, piezasDeArchivo } from "@/lib/laser/cotizar";
import { cn } from "@/lib/utils";

const fmt = (e: number) => `${String(e).replace(".", ",")} mm`;
const AREA = { ancho: 1300, alto: 900 };

type Estado =
  | { fase: "vacio" }
  | { fase: "analizando"; archivo: File }
  | { fase: "listo"; archivo: File; analisis: AnalisisVectorial | null; error?: string; sinVectores?: boolean };

/** ¿Los bytes empiezan como un PDF? (un .ai guardado con compatibilidad PDF lo es). */
async function esPdf(f: File) {
  const cabecera = new TextDecoder().decode(await f.slice(0, 1024).arrayBuffer());
  return cabecera.includes("%PDF-");
}

async function analizarPdfNavegador(f: File) {
  const [{ analizarPdf }, { cargarPdfjs }] = await Promise.all([import("@/lib/archivos/pdf"), import("@/lib/archivos/pdf-navegador")]);
  return analizarPdf(new Uint8Array(await f.arrayBuffer()), await cargarPdfjs());
}

export function CargaArchivo({ materiales, servidor = false }: { materiales: Material[]; servidor?: boolean }) {
  const router = useRouter();
  const laser = materiales.filter((m) => m.laser.compatible);
  const [estado, setEstado] = useState<Estado>({ fase: "vacio" });
  const [unidad, setUnidad] = useState<UnidadDiseno>("mm");
  const [manual, setManual] = useState({ ancho: 200, alto: 150 });
  const [materialId, setMaterialId] = useState(laser[0].id);
  const material = laser.find((m) => m.id === materialId)!;
  const [espesor, setEspesor] = useState(3);
  const colores = material.colores.filter((c) => !c.espesores || c.espesores.includes(espesor));
  const [colorId, setColorId] = useState("transparente");
  const color = colores.find((c) => c.id === colorId) ?? colores[0];
  const [cantidad, setCantidad] = useState(10);
  const [notas, setNotas] = useState("");

  async function procesar(f: File) {
    setEstado({ fase: "analizando", archivo: f });
    const ext = f.name.split(".").pop()!.toLowerCase();
    try {
      // Un .ai solo se analiza si es compatible con PDF; si no, va a revisión.
      const pdf = ext === "pdf" || (ext === "ai" && (await esPdf(f)));
      if (!pdf && ext !== "svg" && ext !== "dxf") {
        setEstado({ fase: "listo", archivo: f, analisis: null });
        return;
      }
      const a = pdf ? await analizarPdfNavegador(f) : ext === "svg" ? await analizarSvg(await f.text()) : analizarDxf(await f.text());
      setUnidad(a.unidadSugerida);
      setEstado({ fase: "listo", archivo: f, analisis: a });
    } catch (e) {
      setEstado({
        fase: "listo",
        archivo: f,
        analisis: null,
        error: e instanceof Error ? e.message : "No se pudo leer el archivo.",
        sinVectores: e instanceof Error && e.name === "PdfSinVectores",
      });
    }
  }

  async function ejemplo(nombre: string, tipo: string) {
    const r = await fetch(`/ejemplos/${nombre}`);
    const b = await r.blob();
    procesar(new File([b], nombre, { type: tipo }));
  }

  const archivo = estado.fase !== "vacio" ? estado.archivo : null;
  const ext = archivo?.name.split(".").pop()?.toLowerCase();
  const analisis = estado.fase === "listo" ? estado.analisis : null;
  const k = MM_POR_UNIDAD[unidad];
  const medidas = analisis
    ? { ancho: analisis.ancho * k, alto: analisis.alto * k, perimetro: analisis.longitud * k, contornos: analisis.contornos }
    : { ancho: manual.ancho, alto: manual.alto, perimetro: 0, contornos: 1 };
  const cabe = (medidas.ancho <= AREA.ancho && medidas.alto <= AREA.alto) || (medidas.alto <= AREA.ancho && medidas.ancho <= AREA.alto);
  const muyChico = medidas.ancho < 5 || medidas.alto < 5;
  const conPrecio = !!analisis && cabe && !muyChico;
  // Las mismas cifras redondeadas que se guardan en el carrito: con ellas cotiza
  // el navegador y revalida el servidor, así el precio no "cambia" al enviar.
  const guardadas = analisis ? medidasDeArchivo(medidas) : null;
  const srv = useCotizacionServidor(servidor && conPrecio, {
    material: material.id,
    espesor,
    color: color.id,
    piezas: (guardadas && piezasDeArchivo(guardadas, cantidad)) || [],
  });
  const precioDemo =
    conPrecio && !servidor && guardadas
      ? precioCorte(
          { anchoMm: guardadas.anchoMm, altoMm: guardadas.altoMm, areaMm2: guardadas.anchoMm * guardadas.altoMm, perimetroMm: guardadas.perimetroMm, inicios: guardadas.inicios },
          { id: material.id, espesor, color: color.id },
          cantidad,
          { estimado: true },
        )
      : null;
  // Con datos reales, el estimado es el del sistema (acomodo + láser por contorno real).
  const precio = servidor
    ? srv.cotizacion && conPrecio && !srv.problema
      ? { total: srv.cotizacion.total, unitario: Math.round((srv.cotizacion.total / cantidad) * 100) / 100, plazoDias: 3 }
      : null
    : precioDemo;
  // No se agrega al carrito un precio de medidas anteriores (mientras llega el nuevo).
  const precioVigente = !!precio && (!servidor || srv.listo);

  function linea(): LineaCarrito {
    const id = nuevoId();
    const ref: ArchivoReferencia = { nombre: archivo!.name, tamanoBytes: archivo!.size, formato: (ext === "svg" || ext === "dxf" || ext === "ai" || ext === "pdf" ? ext : "otro"), referencia: `demo-local:${id}` };
    return {
      id,
      tipo: "laser-archivo",
      productoId: "corte-laser",
      nombre: `Corte láser · ${archivo!.name}`,
      resumen: [
        `${Math.round(medidas.ancho)} × ${Math.round(medidas.alto)} mm${analisis ? ` · ${(medidas.perimetro / 1000).toFixed(2).replace(".", ",")} m de corte` : " (medidas declaradas)"}`,
        `${material.nombre} ${fmt(espesor)} · ${color.nombre}`,
        ...(notas.trim() ? [`Obs.: ${notas.trim().slice(0, 140)}`] : []),
      ],
      configuracion: {
        esquema: "plexiacril.configuracion",
        schemaVersion: 1,
        plantillaId: "archivo-laser",
        plantillaVersion: "1.0.0-demo",
        reglasPrecioVersion: REGLAS_LASER,
        unidades: "mm",
        valores: { ...(guardadas ?? { anchoMm: Math.round(medidas.ancho * 10) / 10, altoMm: Math.round(medidas.alto * 10) / 10, perimetroMm: 0, inicios: 1 }), material: material.id, espesor: String(espesor), color: color.id, unidadesArchivo: unidad, cantidad },
      },
      archivo: ref,
      proceso: "revision-tecnica",
      cantidad,
      precioUnitario: precio?.unitario ?? 0,
      precioEstimado: true,
      requiereRevision: true,
      motivoRevision: analisis ? "Diseño propio: precio estimado sujeto a revisión técnica del archivo." : "Archivo sin análisis automático: se cotiza tras revisión técnica.",
      plazoDias: precio?.plazoDias ?? 3,
      tono: color.hex,
      ilustracion: "laser",
      creadaEn: new Date().toISOString(),
    };
  }

  function alCarrito() {
    agregarLinea(linea());
    toast.success("Diseño agregado al carrito", { description: "Requiere revisión técnica: se enviará como cotización.", action: { label: "Ver carrito", onClick: () => router.push("/carrito") } });
  }

  function cotizar() {
    fijarBorradorCotizacion([linea()]);
    router.push("/cotizacion?origen=configurador");
  }

  if (estado.fase === "vacio")
    return (
      <div className="flex flex-col gap-4">
        <ZonaArchivos aceptar={["dxf", "svg", "ai", "pdf"]} maxMB={20} texto="Arrastra tu archivo o haz clic para elegirlo" detalle="DXF, SVG o PDF vectorial (con vista previa y precio al instante) · AI u otros (cotización con revisión) · máx. 20 MB" alElegir={(fs) => procesar(fs[0])} />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">¿No tienes un archivo a mano? Prueba con:</span>
          <button type="button" className="rounded-full border border-border bg-card px-3 py-1 font-medium hover:border-primary/50" onClick={() => ejemplo("llavero-estrella.svg", "image/svg+xml")}>
            llavero-estrella.svg
          </button>
          <button type="button" className="rounded-full border border-border bg-card px-3 py-1 font-medium hover:border-primary/50" onClick={() => ejemplo("placa-ventilacion.dxf", "application/dxf")}>
            placa-ventilacion.dxf
          </button>
          <button type="button" className="rounded-full border border-border bg-card px-3 py-1 font-medium hover:border-primary/50" onClick={() => ejemplo("placa-agujeros.pdf", "application/pdf")}>
            placa-agujeros.pdf
          </button>
        </div>
      </div>
    );

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.2fr_1fr]">
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
          <span className="grid size-10 place-items-center rounded-lg bg-primary-soft text-primary">{analisis ? <FileCheck2 className="size-5" /> : <FileText className="size-5" />}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{archivo!.name}</p>
            <p className="text-xs text-muted-foreground">
              {(archivo!.size / 1024).toFixed(1).replace(".", ",")} KB · {ext?.toUpperCase()} · el archivo no sale de tu navegador (demo)
            </p>
          </div>
          <button type="button" onClick={() => setEstado({ fase: "vacio" })} className="grid size-8 place-items-center rounded-lg hover:bg-muted" aria-label="Quitar archivo">
            <X className="size-4" />
          </button>
        </div>
        <div className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-2xl border border-border bg-[#fbfcfe] reticula">
          {estado.fase === "analizando" ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Analizando geometría…
            </p>
          ) : analisis ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(analisis.previa)}`} alt={`Vista previa de ${archivo!.name}`} className="size-full object-contain p-6" />
          ) : (
            <div className="flex max-w-sm flex-col items-center gap-2 p-6 text-center">
              <FileQuestion className="size-8 text-muted-foreground" />
              <p className="font-medium">
                {estado.fase === "listo" && estado.sinVectores ? "Tu PDF no tiene trazos vectoriales" : estado.fase === "listo" && estado.error ? "No pudimos leer el archivo" : "Vista previa no disponible"}
              </p>
              <p className="text-sm text-muted-foreground">
                {estado.fase === "listo" && estado.error ? estado.error : `Los archivos ${ext?.toUpperCase()} se revisan manualmente.`} Puedes continuar con una solicitud de cotización: un técnico revisará tu diseño.
              </p>
            </div>
          )}
          {analisis && (
            <span className="absolute bottom-3 left-3 rounded-md bg-card/90 px-2 py-1 font-mono text-[11px] shadow-sm">
              {Math.round(medidas.ancho)} × {Math.round(medidas.alto)} mm
            </span>
          )}
        </div>
        {analisis && (
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            {[
              ["Ancho", `${medidas.ancho.toFixed(1).replace(".", ",")} mm`],
              ["Alto", `${medidas.alto.toFixed(1).replace(".", ",")} mm`],
              ["Longitud de corte", `${(medidas.perimetro / 1000).toFixed(2).replace(".", ",")} m`],
              ["Contornos (aprox.)", String(medidas.contornos)],
            ].map(([a, b]) => (
              <div key={a} className="rounded-xl border border-border bg-card p-3">
                <dt className="text-xs text-muted-foreground">{a}</dt>
                <dd className="font-mono font-semibold">{b}</dd>
              </div>
            ))}
          </dl>
        )}
        {analisis?.avisos.map((a) => (
          <p key={a} className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {a}
          </p>
        ))}
      </div>

      <div className="flex flex-col gap-6">
        {analisis ? (
          <Campo etiqueta="Unidades del diseño" htmlFor="unidad" ayuda="Confirma en qué unidades está dibujado tu archivo: cambia las medidas resultantes.">
            <Selector id="unidad" value={unidad} onChange={(e) => setUnidad(e.target.value as UnidadDiseno)}>
              {(Object.keys(ETIQUETA_UNIDAD) as UnidadDiseno[]).map((u) => (
                <option key={u} value={u}>
                  {ETIQUETA_UNIDAD[u]}
                </option>
              ))}
            </Selector>
          </Campo>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Ancho de la pieza (mm)" htmlFor="am">
              <Entrada id="am" type="number" min={5} max={1300} value={manual.ancho} onChange={(e) => setManual((m) => ({ ...m, ancho: Number(e.target.value) }))} />
            </Campo>
            <Campo etiqueta="Alto de la pieza (mm)" htmlFor="al">
              <Entrada id="al" type="number" min={5} max={1300} value={manual.alto} onChange={(e) => setManual((m) => ({ ...m, alto: Number(e.target.value) }))} />
            </Campo>
          </div>
        )}
        {!cabe && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">El diseño supera el área útil de corte ({AREA.ancho} × {AREA.alto} mm, demo). Revisa las unidades o solicita una cotización especial.</p>}
        <ControlChips etiqueta="Material" valor={materialId} opciones={laser.map((m) => ({ valor: m.id, etiqueta: m.nombre }))} alCambiar={(x) => {
          setMaterialId(x);
          const m = laser.find((y) => y.id === x)!;
          if (!m.laser.espesores.includes(espesor)) setEspesor(m.laser.espesores[0]);
        }} />
        <ControlChips etiqueta="Espesor" valor={String(espesor)} opciones={material.laser.espesores.map((e) => ({ valor: String(e), etiqueta: fmt(e) }))} alCambiar={(x) => setEspesor(Number(x))} />
        <ControlColor etiqueta="Color" valor={color.id} opciones={colores.map((c) => ({ valor: c.id, etiqueta: c.nombre, muestra: c.hex, acabado: c.acabado }))} alCambiar={setColorId} />
        <ControlNumero etiqueta="Cantidad de piezas" valor={cantidad} min={1} max={2000} paso={1} unidad="u" alCambiar={(n) => setCantidad(Math.max(1, Math.min(2000, Math.round(n))))} />
        <Campo etiqueta="Observaciones" htmlFor="notas" opcional>
          <AreaTexto id="notas" value={notas} maxLength={500} onChange={(e) => setNotas(e.target.value)} placeholder="Grabados, capas a ignorar, acabados, tolerancias…" />
        </Campo>
        <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card">
          {precio ? (
            <div className="flex items-end justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Precio estimado · {cantidad} piezas · IGV incl.</p>
                <p className={cn("text-3xl font-semibold tabular-nums", srv.cargando && "opacity-60")}>{soles(precio.total)}</p>
                <p className="text-xs text-muted-foreground">{soles(precio.unitario)} por pieza · sujeto a revisión técnica</p>
              </div>
              <SelloDemo />
            </div>
          ) : estado.fase === "analizando" ? (
            <p className="text-sm text-muted-foreground">Analizando el archivo…</p>
          ) : servidor && conPrecio && !srv.problema ? (
            <p className="text-sm text-muted-foreground">Calculando precio estimado…</p>
          ) : servidor && conPrecio && srv.problema ? (
            <p className="text-sm text-danger" role="alert">
              {srv.problema} Puedes solicitar una cotización: un técnico revisará tu diseño.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Este archivo se cotiza después de una revisión técnica. Te enviaremos el precio final por correo.</p>
          )}
          <Boton tamano="lg" onClick={cotizar} disabled={estado.fase === "analizando" || (!cabe && !!analisis)}>
            <FileQuestion /> Solicitar cotización
          </Boton>
          {precio && (
            <Boton tamano="lg" variante="secundario" onClick={alCarrito} disabled={!precioVigente}>
              <ShoppingBag /> Agregar al carrito (para cotizar)
            </Boton>
          )}
          <p className="text-xs text-muted-foreground">Los diseños propios no se cobran automáticamente: se confirman después de validar el archivo (contornos, escala y material).</p>
        </div>
      </div>
    </div>
  );
}
