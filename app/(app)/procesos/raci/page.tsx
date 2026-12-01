import type { Metadata } from "next";
import { AREAS, ORDEN_AREAS } from "@/lib/biblioteca/estructura";
import { filasRaci, puestosOrdenados } from "@/lib/biblioteca/consultas";
import { CabeceraBiblioteca } from "@/components/procesos/comun";
import { RaciGlobal } from "@/components/procesos/raci-global";

export const metadata: Metadata = { title: "Matriz RACI · Plexiacril" };

/** La matriz RACI de toda la empresa: cada actividad documentada contra cada puesto. */
export default function Page() {
  return (
    <>
      <CabeceraBiblioteca titulo="Matriz RACI" antetitulo="Biblioteca de procesos y puestos">
        Para cada actividad: quién la <strong className="text-foreground font-medium">R</strong>ealiza, quién la{" "}
        <strong className="text-foreground font-medium">A</strong>prueba, a quién se{" "}
        <strong className="text-foreground font-medium">C</strong>onsulta y a quién se{" "}
        <strong className="text-foreground font-medium">I</strong>nforma. Regla: cada actividad tiene exactamente un
        aprobador y al menos un responsable.
      </CabeceraBiblioteca>
      <RaciGlobal filas={filasRaci()} puestos={puestosOrdenados()} areas={ORDEN_AREAS.map((a) => AREAS[a])} />
    </>
  );
}
