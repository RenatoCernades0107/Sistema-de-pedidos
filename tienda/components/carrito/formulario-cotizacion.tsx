"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { FileText, ImageIcon, Loader2, Send, X } from "lucide-react";
import type { ArchivoReferencia, SolicitudCotizacion } from "@/lib/dominio/tipos";
import { fijarBorradorCotizacion, guardarCotizacion, nuevoId, quitarLineas, useBorradorCotizacion, useCarrito } from "@/lib/carrito/carrito";
import { soles } from "@/lib/formato";
import { Boton } from "@/components/ui/boton";
import { AreaTexto, Campo, Entrada, Selector } from "@/components/ui/campos";
import { PEDIDOS_REALES } from "@/lib/config/modulos";
import { validarDocumento } from "@/lib/validaciones";
import { ZonaArchivos } from "@/components/laser/zona-archivos";
import { Miniatura } from "./miniatura";

type Adjunto = { id: string; archivo: File; url?: string };

const formatoDe = (n: string): ArchivoReferencia["formato"] => {
  const e = n.split(".").pop()?.toLowerCase() ?? "";
  if (["dxf", "svg", "ai", "pdf"].includes(e)) return e as ArchivoReferencia["formato"];
  if (["jpg", "jpeg", "png", "webp", "heic"].includes(e)) return "imagen";
  return "otro";
};

export function FormularioCotizacion({ modo = "general" }: { modo?: "general" | "laser-especial" }) {
  const router = useRouter();
  const sp = useSearchParams();
  const origen = sp.get("origen");
  const carrito = useCarrito();
  const borrador = useBorradorCotizacion();
  const lineas = useMemo(
    () => (origen === "configurador" ? borrador : origen === "carrito" ? carrito.filter((l) => l.requiereRevision) : []),
    [origen, borrador, carrito],
  );
  const [clave] = useState(() => nuevoId());
  const [enviando, setEnviando] = useState(false);
  const [datos, setDatos] = useState({ nombre: "", email: "", telefono: "", empresa: "", tipoDocumento: "DNI" as "DNI" | "RUC" | "CE", numeroDocumento: "" });
  const [descripcion, setDescripcion] = useState("");
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  const [errores, setErrores] = useState<Record<string, string>>({});

  useEffect(() => () => adjuntos.forEach((a) => a.url && URL.revokeObjectURL(a.url)), [adjuntos]);

  // Con pedidos reales, una solicitud sin productos es un «proyecto»: va con sus archivos al correo de ventas.
  const esProyecto = PEDIDOS_REALES && !lineas.length;
  const MAX_TOTAL = 4 * 1024 * 1024;

  function agregarArchivos(fs: File[]) {
    setAdjuntos((a) => [...a, ...fs.map((f) => ({ id: nuevoId(), archivo: f, url: f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined }))].slice(0, 6));
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (datos.nombre.trim().length < 3) er.nombre = "Ingresa tu nombre.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email)) er.email = "Ingresa un correo válido.";
    if (!/^[+\d\s-]{7,20}$/.test(datos.telefono)) er.telefono = "Ingresa un teléfono válido.";
    if (PEDIDOS_REALES && (!esProyecto || datos.numeroDocumento)) {
      // Con pedidos reales (en un proyecto, el documento es opcional) se registra en el sistema: el cliente se busca o se crea por su documento.
      const doc = validarDocumento(datos.tipoDocumento, datos.numeroDocumento);
      if (doc) er.numeroDocumento = doc;
      if (datos.tipoDocumento === "RUC" && datos.empresa.trim().length < 3) er.empresa = "Ingresa la razón social.";
    }
    if (esProyecto) {
      if (descripcion.trim().length < 10) er.descripcion = "Cuéntanos qué necesitas (al menos 10 caracteres).";
      if (adjuntos.reduce((t, a) => t + a.archivo.size, 0) > MAX_TOTAL) er.adjuntos = "Los archivos pesan más de 4 MB en total. Quita alguno o envíalo por WhatsApp.";
    } else if (!lineas.length && descripcion.trim().length < 10 && !adjuntos.length) er.descripcion = "Cuéntanos qué necesitas (al menos 10 caracteres) o adjunta un archivo.";
    setErrores(er);
    if (Object.keys(er).length) return;
    setEnviando(true);
    try {
      const r = esProyecto ? await enviarProyecto() : await fetch("/api/cotizaciones", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          claveIdempotencia: clave,
          cliente: {
            nombre: datos.nombre,
            email: datos.email,
            telefono: datos.telefono,
            empresa: datos.empresa || undefined,
            ...(PEDIDOS_REALES && {
              tipoDocumento: datos.tipoDocumento,
              numeroDocumento: datos.numeroDocumento,
              razonSocial: datos.tipoDocumento === "RUC" ? datos.empresa : undefined,
            }),
          },
          descripcion: (modo === "laser-especial" ? "[Corte láser especial] " : "") + descripcion,
          lineas,
          adjuntos: adjuntos.map<ArchivoReferencia>((a) => ({ nombre: a.archivo.name.slice(0, 200), tamanoBytes: a.archivo.size, formato: formatoDe(a.archivo.name), referencia: `demo-local:${a.id}` })),
        }),
      });
      const j = (await r.json()) as { ok: true; dato: SolicitudCotizacion } | { ok: false; error: string };
      if (!j.ok) {
        toast.error(j.error);
        return;
      }
      guardarCotizacion(j.dato);
      if (origen === "carrito") quitarLineas(lineas.map((l) => l.id));
      if (origen === "configurador") fijarBorradorCotizacion([]);
      router.push(`/cotizacion/${j.dato.codigo}`);
    } catch {
      toast.error("No se pudo enviar la solicitud. Intenta otra vez.");
    } finally {
      setEnviando(false);
    }
  }

  function enviarProyecto() {
    const f = new FormData();
    f.set(
      "datos",
      JSON.stringify({
        claveIdempotencia: clave,
        nombre: datos.nombre,
        email: datos.email,
        telefono: datos.telefono,
        empresa: datos.empresa || undefined,
        documento: datos.numeroDocumento ? `${datos.tipoDocumento} ${datos.numeroDocumento}` : undefined,
        descripcion: (modo === "laser-especial" ? "[Corte láser especial] " : "") + descripcion,
      }),
    );
    for (const a of adjuntos) f.append("archivos", a.archivo, a.archivo.name);
    return fetch("/api/proyectos", { method: "POST", body: f });
  }

  return (
    <form onSubmit={enviar} className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_380px]" noValidate>
      <div className="flex flex-col gap-6">
        {lineas.length > 0 && (
          <section className="rounded-2xl border border-border bg-card p-5 shadow-card">
            <h2 className="mb-3 font-semibold">Productos a cotizar</h2>
            <ul className="divide-y divide-border">
              {lineas.map((l) => (
                <li key={l.id} className="flex gap-3 py-3">
                  <Miniatura linea={l} className="size-14 p-1" />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium">{l.nombre}</p>
                    {l.resumen.map((r) => (
                      <p key={r} className="text-muted-foreground">
                        {r}
                      </p>
                    ))}
                  </div>
                  <div className="text-right text-sm">
                    <p className="font-medium">× {l.cantidad}</p>
                    {l.precioUnitario > 0 && <p className="text-xs text-muted-foreground">ref. {soles(l.precioUnitario * l.cantidad)}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card">
          <h2 className="font-semibold">{modo === "laser-especial" ? "Describe tu proyecto de corte" : "¿Qué necesitas?"}</h2>
          <Campo etiqueta="Descripción" htmlFor="desc" error={errores.descripcion} opcional={lineas.length > 0}>
            <AreaTexto
              id="desc"
              rows={5}
              maxLength={3000}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder={
                modo === "laser-especial"
                  ? "Ej.: 200 piezas de un logo de 30 cm en acrílico negro de 3 mm, con grabado. Adjunto un boceto y una foto de referencia."
                  : "Cantidades, medidas, materiales, fecha requerida, uso del producto…"
              }
              aria-invalid={!!errores.descripcion}
            />
          </Campo>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">
              Archivos de referencia <span className="font-normal text-muted-foreground">(opcional, hasta 6)</span>
            </p>
            <ZonaArchivos aceptar={["jpg", "jpeg", "png", "webp", "pdf", "dxf", "svg", "ai"]} maxMB={esProyecto ? 4 : 15} multiple texto="Adjunta tu diseño, bocetos o fotos" detalle={esProyecto ? "JPG, PNG, WEBP, PDF, DXF, SVG o AI · hasta 4 MB en total. ¿Pesa más? Envíalo por WhatsApp." : `JPG, PNG, WEBP, PDF, DXF, SVG o AI · máx. 15 MB c/u · ${PEDIDOS_REALES ? "no se suben: te los pediremos por WhatsApp o correo" : "en la demo no se suben"}`} alElegir={agregarArchivos} />
            {errores.adjuntos && <p className="text-sm text-danger">{errores.adjuntos}</p>}
            {adjuntos.length > 0 && (
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {adjuntos.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 rounded-xl border border-border p-2">
                    {a.url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.url} alt="" className="size-12 rounded-lg object-cover" />
                    ) : (
                      <span className="grid size-12 place-items-center rounded-lg bg-muted">{formatoDe(a.archivo.name) === "imagen" ? <ImageIcon className="size-5" /> : <FileText className="size-5" />}</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.archivo.name}</span>
                      <span className="text-xs text-muted-foreground">{(a.archivo.size / 1024).toFixed(0)} KB</span>
                    </span>
                    <button type="button" onClick={() => setAdjuntos((x) => x.filter((y) => y.id !== a.id))} className="grid size-8 place-items-center rounded-lg hover:bg-muted" aria-label={`Quitar ${a.archivo.name}`}>
                      <X className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card">
          <h2 className="font-semibold">Tus datos de contacto</h2>
          <Campo etiqueta="Nombre" htmlFor="cn" error={errores.nombre}>
            <Entrada id="cn" autoComplete="name" value={datos.nombre} onChange={(e) => setDatos((d) => ({ ...d, nombre: e.target.value }))} aria-invalid={!!errores.nombre} />
          </Campo>
          {PEDIDOS_REALES && (
            <div className="grid grid-cols-[120px_1fr] gap-3">
              <Campo etiqueta="Documento" htmlFor="ctd">
                <Selector id="ctd" value={datos.tipoDocumento} onChange={(e) => setDatos((d) => ({ ...d, tipoDocumento: e.target.value as "DNI" | "RUC" | "CE" }))}>
                  <option value="DNI">DNI</option>
                  <option value="RUC">RUC</option>
                  <option value="CE">C. ext.</option>
                </Selector>
              </Campo>
              <Campo etiqueta="Número" htmlFor="cnd" error={errores.numeroDocumento}>
                <Entrada id="cnd" inputMode="numeric" value={datos.numeroDocumento} onChange={(e) => setDatos((d) => ({ ...d, numeroDocumento: e.target.value.trim() }))} aria-invalid={!!errores.numeroDocumento} />
              </Campo>
            </div>
          )}
          <Campo
            etiqueta={PEDIDOS_REALES && datos.tipoDocumento === "RUC" ? "Razón social" : "Empresa"}
            htmlFor="ce"
            opcional={!(PEDIDOS_REALES && datos.tipoDocumento === "RUC")}
            error={errores.empresa}
          >
            <Entrada id="ce" autoComplete="organization" value={datos.empresa} onChange={(e) => setDatos((d) => ({ ...d, empresa: e.target.value }))} aria-invalid={!!errores.empresa} />
          </Campo>
          <Campo etiqueta="Correo" htmlFor="cm" error={errores.email}>
            <Entrada id="cm" type="email" autoComplete="email" value={datos.email} onChange={(e) => setDatos((d) => ({ ...d, email: e.target.value }))} aria-invalid={!!errores.email} />
          </Campo>
          <Campo etiqueta="Teléfono / WhatsApp" htmlFor="ct" error={errores.telefono}>
            <Entrada id="ct" type="tel" autoComplete="tel" value={datos.telefono} onChange={(e) => setDatos((d) => ({ ...d, telefono: e.target.value }))} aria-invalid={!!errores.telefono} />
          </Campo>
          <Boton type="submit" tamano="lg" disabled={enviando}>
            {enviando ? <Loader2 className="animate-spin" /> : <Send />} {enviando ? "Enviando…" : PEDIDOS_REALES ? "Enviar solicitud" : "Enviar solicitud (simulada)"}
          </Boton>
          <p className="text-xs text-muted-foreground">
            {PEDIDOS_REALES
              ? esProyecto
                ? "Tu proyecto y tus archivos llegan a nuestro equipo de ventas. Te responderemos por WhatsApp o correo."
                : "Tu solicitud llega a nuestro equipo de ventas con los precios vigentes. Te responderemos por WhatsApp o correo."
              : "Demo: la solicitud no llega a ventas ni se guardan tus datos en un servidor. En producción aparecerá en el sistema administrativo con canal “e-commerce”."}
          </p>
        </div>
      </aside>
    </form>
  );
}
