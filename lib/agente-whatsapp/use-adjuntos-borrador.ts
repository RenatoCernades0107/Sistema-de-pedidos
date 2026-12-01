"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { MIME_ADJUNTOS } from "@/lib/adjuntos";
import type { ArchivoBorradorPedido } from "@/lib/borradores";
import { clienteNavegador } from "@/lib/supabase-cliente";
import { useAvisoSalida } from "@/lib/use-aviso-salida";

const BUCKET = "whatsapp_borradores";
type ArchivosPorLinea = Record<string, File[]>;
type RutasPorLinea = Record<string, ArchivoBorradorPedido[]>;
const subiendo = new Map<string, Promise<boolean>>();

export function useAdjuntosBorrador(
  ambito: { conversacionId: string; usuarioId: string } | null,
  inicial: RutasPorLinea | undefined,
) {
  const [archivos, setArchivos] = useState<ArchivosPorLinea>({});
  const [rutas, setRutas] = useState<RutasPorLinea>(inicial ?? {});
  const [cargando, setCargando] = useState(!!inicial && Object.keys(inicial).length > 0);
  const [subidas, setSubidas] = useState(0);
  const [faltantes, setFaltantes] = useState<string[]>([]);
  const descriptor = useRef(new WeakMap<File, ArchivoBorradorPedido>());
  const temporales = useRef(new Set(Object.values(inicial ?? {}).flat().map((a) => a.ruta)));
  const prefijo = ambito ? `${ambito.usuarioId}/${ambito.conversacionId}/` : null;
  useAvisoSalida(subidas > 0);

  useEffect(() => {
    if (!inicial || !prefijo) return;
    let vigente = true;
    const bucket = clienteNavegador().storage.from(BUCKET);
    const abrir = async () => {
      const recuperados: ArchivosPorLinea = {};
      const omitidos: string[] = [];
      await Promise.all(Object.entries(inicial).map(async ([clave, fichas]) => {
        const lista = await Promise.all(fichas.map(async (a) => {
          if (!a.ruta.startsWith(prefijo)) return null;
          await subiendo.get(a.ruta);
          const { data } = await bucket.download(a.ruta).catch(() => ({ data: null }));
          if (!data) {
            omitidos.push(a.nombre);
            return null;
          }
          const archivo = new File([data], a.nombre, { type: a.mime });
          descriptor.current.set(archivo, a);
          return archivo;
        }));
        recuperados[clave] = lista.filter((a): a is File => !!a);
      }));
      if (vigente) {
        setArchivos(recuperados);
        setFaltantes(omitidos);
        setCargando(false);
      }
    };
    void abrir();
    return () => { vigente = false; };
  }, [inicial, prefijo]);

  const cambiar = (clave: string, siguientes: File[]) => {
    setArchivos((a) => ({ ...a, [clave]: siguientes }));
    if (!prefijo) return;
    const bucket = clienteNavegador().storage.from(BUCKET);
    const fichas = siguientes.flatMap((archivo): ArchivoBorradorPedido[] => {
      const anterior = descriptor.current.get(archivo);
      if (anterior) return [anterior];
      const mime = MIME_ADJUNTOS.find((t) => t === archivo.type);
      if (!mime) return [];
      const ruta = prefijo + crypto.randomUUID();
      const nueva = { ruta, nombre: archivo.name.slice(0, 300), mime };
      descriptor.current.set(archivo, nueva);
      temporales.current.add(ruta);
      setSubidas((n) => n + 1);
      const tarea = bucket.upload(ruta, archivo, { contentType: mime }).then(({ error }) => !error).catch(() => false);
      subiendo.set(ruta, tarea);
      void tarea.then((ok) => {
        subiendo.delete(ruta);
        setSubidas((n) => n - 1);
        if (!ok) {
          descriptor.current.delete(archivo);
          toast.error(`No se pudo guardar “${archivo.name}” en el borrador.`, { description: "Quita el archivo y vuelve a adjuntarlo para reintentar." });
        }
      });
      return [nueva];
    });
    setRutas((r) => ({ ...r, [clave]: fichas }));
  };

  const conservarLineas = (claves: Set<string>) => {
    setArchivos((a) => Object.fromEntries(Object.entries(a).filter(([clave]) => claves.has(clave))));
    if (prefijo) setRutas((r) => Object.fromEntries(Object.entries(r).filter(([clave]) => claves.has(clave))));
  };

  const terminar = async () => {
    if (!prefijo || !temporales.current.size) return;
    const rutas = [...temporales.current];
    await Promise.all(rutas.map((ruta) => subiendo.get(ruta)));
    await clienteNavegador().storage.from(BUCKET).remove(rutas).catch(() => {});
  };

  return { archivos, rutas, cargando, faltantes, cambiar, conservarLineas, terminar };
}
