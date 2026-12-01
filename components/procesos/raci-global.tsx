"use client";

import { useMemo, useState } from "react";
import type { FilaRaci } from "@/lib/biblioteca/consultas";
import type { Area, Puesto } from "@/lib/biblioteca/tipos";
import { Opciones } from "@/components/ui/campo";
import { LeyendaRaci, TablaRaci } from "./tabla-raci";

/**
 * La matriz RACI de toda la empresa, filtrable por área (columnas) y por proceso
 * (filas). Un puesto sin ninguna letra en lo que se ve es una señal: o le faltan
 * funciones escritas, o sobra.
 */
export function RaciGlobal({
  filas,
  puestos,
  areas,
}: {
  filas: FilaRaci[];
  puestos: Puesto[];
  areas: Area[];
}) {
  const [area, setArea] = useState("todas");
  const [proceso, setProceso] = useState("todos");

  const procesos = useMemo(() => [...new Map(filas.map((f) => [f.proceso.codigo, f.proceso])).values()], [filas]);
  const filasVisibles = proceso === "todos" ? filas : filas.filter((f) => f.proceso.codigo === proceso);
  const puestosVisibles = area === "todas" ? puestos : puestos.filter((p) => p.area === area);
  const sinLetras = puestosVisibles.filter((p) => !filasVisibles.some((f) => f.subproceso.raci[p.codigo]));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <Filtro etiqueta="Área">
          <Opciones
            valores={[area]}
            onToggle={setArea}
            opciones={[{ valor: "todas", label: "Todas" }, ...areas.map((a) => ({ valor: a.codigo, label: a.nombre }))]}
          />
        </Filtro>
        {procesos.length > 1 && (
          <Filtro etiqueta="Proceso">
            <Opciones
              valores={[proceso]}
              onToggle={setProceso}
              opciones={[
                { valor: "todos", label: "Todos" },
                ...procesos.map((p) => ({ valor: p.codigo, label: `${p.codigo} ${p.nombre}` })),
              ]}
            />
          </Filtro>
        )}
      </div>

      {filasVisibles.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">No hay actividades para este filtro.</p>
      ) : (
        <TablaRaci filas={filasVisibles} puestos={puestosVisibles} mostrarProceso />
      )}

      {sinLetras.length > 0 && filasVisibles.length > 0 && (
        <p className="text-muted-foreground text-xs">
          Sin actividades en lo que se ve: {sinLetras.map((p) => p.nombre).join(", ")}. Aparecerán cuando se
          documenten los procesos donde participan.
        </p>
      )}

      <LeyendaRaci />
    </div>
  );
}

function Filtro({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
      <span className="text-muted-foreground w-16 shrink-0 pt-1.5 text-xs font-medium">{etiqueta}</span>
      {children}
    </div>
  );
}
