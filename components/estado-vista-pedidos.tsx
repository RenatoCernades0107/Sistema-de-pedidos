"use client";

import { createContext, useContext, useState, type Dispatch, type SetStateAction } from "react";
import type { ClaseItem, Estado } from "@/lib/dominio";

export type RangoPedidos = "7" | "30" | "90" | "todo";

interface VistaPedidos {
  modo: "lista" | "kanban";
  q: string;
  estado: Estado | "todos";
  clase: ClaseItem | "todos";
  responsable: string;
  rango: RangoPedidos;
  pagina: number;
}

export const VISTA_PEDIDOS_INICIAL: VistaPedidos = {
  modo: "kanban",
  q: "",
  estado: "todos",
  clase: "todos",
  responsable: "todos",
  rango: "todo",
  pagina: 1,
};

const Contexto = createContext<[VistaPedidos, Dispatch<SetStateAction<VistaPedidos>>] | null>(null);

/** Vive en el layout: la búsqueda vuelve con la lista y queda fuera de la URL. */
export function EstadoVistaPedidos({ children }: { children: React.ReactNode }) {
  const estado = useState(VISTA_PEDIDOS_INICIAL);
  return <Contexto.Provider value={estado}>{children}</Contexto.Provider>;
}

export function useEstadoVistaPedidos() {
  const estado = useContext(Contexto);
  if (!estado) throw new Error("Falta EstadoVistaPedidos en el layout");
  return estado;
}
