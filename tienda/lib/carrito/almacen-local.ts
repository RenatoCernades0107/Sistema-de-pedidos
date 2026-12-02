"use client";

import { useSyncExternalStore } from "react";

/**
 * Almacén pequeño persistido en localStorage, compatible con el render del
 * servidor: en el servidor (y en la primera pasada de hidratación) devuelve el
 * valor inicial, y luego el guardado. Tolera que localStorage no exista o falle
 * (modo privado, bloqueos): en ese caso funciona solo en memoria.
 */
export function crearAlmacen<T>(clave: string, inicial: T) {
  let valor: T = inicial;
  let cargado = false;
  const oyentes = new Set<() => void>();

  function cargar() {
    if (cargado || typeof window === "undefined") return;
    cargado = true;
    try {
      const crudo = window.localStorage.getItem(clave);
      if (crudo) valor = JSON.parse(crudo) as T;
    } catch {
      /* sin almacenamiento: queda en memoria */
    }
  }

  function guardar() {
    try {
      window.localStorage.setItem(clave, JSON.stringify(valor));
    } catch {
      /* idem */
    }
  }

  function suscribir(fn: () => void) {
    oyentes.add(fn);
    const alCambiarOtraPestana = (e: StorageEvent) => {
      if (e.key !== clave) return;
      try {
        valor = e.newValue ? (JSON.parse(e.newValue) as T) : inicial;
      } catch {
        valor = inicial;
      }
      fn();
    };
    window.addEventListener("storage", alCambiarOtraPestana);
    return () => {
      oyentes.delete(fn);
      window.removeEventListener("storage", alCambiarOtraPestana);
    };
  }

  return {
    leer(): T {
      cargar();
      return valor;
    },
    escribir(f: (v: T) => T) {
      cargar();
      valor = f(valor);
      guardar();
      oyentes.forEach((o) => o());
    },
    useValor(): T {
      return useSyncExternalStore(
        suscribir,
        () => {
          cargar();
          return valor;
        },
        () => inicial,
      );
    },
    /** true cuando ya se leyó el valor guardado (para no mostrar "carrito vacío" antes de tiempo). */
    useListo(): boolean {
      return useSyncExternalStore(suscribir, () => true, () => false);
    },
  };
}
