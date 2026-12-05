"use client";

import { useEffect, useState } from "react";
import {
  actualizarEditor,
  esquemaEditoresPendientes,
  type ClaseEnCurso,
  type EditorEnCurso,
} from "@/lib/borradores-editores";

export function useEditoresPendientes(
  iniciales: EditorEnCurso[],
  claveLocal?: string,
) {
  const [editores, setEditores] = useState(iniciales);
  const [listaCargada, setListaCargada] = useState(false);

  // La edición de una cotización existente tiene su propio borrador de editores.
  useEffect(() => {
    if (!claveLocal) return;
    let vigente = true;
    queueMicrotask(() => {
      if (!vigente) return;
      try {
        const json = localStorage.getItem(claveLocal);
        const datos = json && esquemaEditoresPendientes.safeParse(JSON.parse(json));
        if (datos && datos.success) setEditores(datos.data);
      } catch { /* El editor también funciona sin almacenamiento local. */ }
      setListaCargada(true);
    });
    return () => { vigente = false; };
  }, [claveLocal]);

  useEffect(() => {
    if (!claveLocal || !listaCargada) return;
    try {
      if (editores.length) localStorage.setItem(claveLocal, JSON.stringify(editores));
      else localStorage.removeItem(claveLocal);
    } catch { /* El avance sigue disponible en el formulario. */ }
  }, [claveLocal, editores, listaCargada]);

  const actualizar = (clase: ClaseEnCurso, clave: string | null, borrador: EditorEnCurso | null) =>
    setEditores((previos) => actualizarEditor(previos, clase, clave, borrador));

  return { editores, actualizar };
}
