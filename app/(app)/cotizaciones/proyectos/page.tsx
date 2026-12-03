import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirSesion } from "@/lib/sesion";
import { clienteServidor } from "@/lib/supabase-servidor";
import { RUTA_PEDIDOS } from "@/lib/dominio";
import { BotonAtendido } from "./boton-atendido";

type Archivo = { nombre: string; ruta: string; tamano: number };

/** «Cotiza un proyecto» de la tienda online: lo que llegó con descripción y archivos. */
export default async function Page({ searchParams }: { searchParams: Promise<{ codigo?: string }> }) {
  const perfil = await exigirSesion();
  if (perfil.rol !== "administracion" && perfil.rol !== "ventas") redirect(RUTA_PEDIDOS);
  const { codigo } = await searchParams;
  const supabase = await clienteServidor();
  const { data } = await supabase.from("tienda_proyectos").select("*").order("creado_en", { ascending: false }).limit(100);
  const proyectos = data ?? [];
  const rutas = proyectos.flatMap((p) => (p.archivos as Archivo[]).map((a) => a.ruta));
  const firmados = rutas.length ? (await supabase.storage.from("tienda-proyectos").createSignedUrls(rutas, 3600)).data ?? [] : [];
  const url = new Map(firmados.map((f) => [f.path, f.signedUrl]));

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 p-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Proyectos de la tienda</h1>
        <Link href="/cotizaciones" className="text-sm text-primary hover:underline">
          ← Cotizaciones
        </Link>
      </div>
      {!proyectos.length && <p className="text-sm text-muted-foreground">Todavía no llegó ningún proyecto desde la tienda.</p>}
      {proyectos.map((p) => (
        <article
          key={p.id}
          id={p.codigo}
          className={"rounded-xl border bg-card p-4 " + (p.codigo === codigo ? "border-primary ring-2 ring-primary/30" : "") + (p.atendido ? " opacity-60" : "")}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-medium">
                {p.nombre}
                {p.empresa && <span className="text-muted-foreground"> · {p.empresa}</span>}
              </p>
              <p className="text-xs text-muted-foreground">
                {p.codigo} · {new Date(p.creado_en).toLocaleString("es-PE", { timeZone: "America/Lima" })}
                {p.documento && ` · ${p.documento}`}
              </p>
            </div>
            <BotonAtendido id={p.id} atendido={p.atendido} />
          </div>
          <p className="mt-3 text-sm whitespace-pre-wrap">{p.descripcion}</p>
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <a className="text-primary hover:underline" href={`mailto:${p.email}`}>{p.email}</a>
            <a className="text-primary hover:underline" href={`https://wa.me/${p.telefono.replace(/\D/g, "").replace(/^(9\d{8})$/, "51$1")}`} target="_blank" rel="noreferrer">
              WhatsApp {p.telefono}
            </a>
          </p>
          {(p.archivos as Archivo[]).length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {(p.archivos as Archivo[]).map((a) => (
                <li key={a.ruta}>
                  <a href={url.get(a.ruta) ?? "#"} target="_blank" rel="noreferrer" className="inline-block rounded-lg border px-2 py-1 text-xs hover:bg-muted">
                    {a.nombre} · {Math.max(1, Math.round(a.tamano / 1024))} KB
                  </a>
                </li>
              ))}
            </ul>
          )}
        </article>
      ))}
    </div>
  );
}
