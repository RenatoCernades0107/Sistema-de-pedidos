"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { Layers, Plus, X } from "lucide-react";
import { materialDeCorte } from "@/lib/cortes/guardado";
import { MODALIDADES } from "@/lib/cortes/calcular";
import {
  PLANCHAS_MAXIMAS,
  hastaDosDecimales,
  planchasCalculadas,
  planchasDe,
  planchasPorFormatoDe,
  type LineaDePedido,
} from "@/lib/pedido-lineas";
import { sobrantesUsados } from "@/lib/cortes/guardado";
import { normalizarMedidas, sobrantesDeCorte } from "@/lib/sobrantes";
import { almacenDeLugar, type Almacen } from "@/lib/almacenes";
import { lugarDeCorte } from "@/lib/cortes/guardado";
import { SelectorAlmacen } from "@/components/almacen/comun";
import type { Resultado } from "@/app/(app)/acciones";
import { Button } from "@/components/ui/button";
import { Campo } from "@/components/ui/campo";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** Lo anotado de cada corte; si mezcla formatos, también lo de cada uno (`planchas` es la suma). */
export type PlanchasAnotadas = { posicion: number; planchas: number; porFormato?: Record<string, number> | null }[];
export type SobrantesGuardados = {
  posicion: number;
  /** Cada pedazo, con el almacén al que se fue (y, en un producto terminado, su material). */
  piezas: { largo: number; ancho: number; ubicacion: string | null; almacenId: string; grupoId?: string | null }[];
}[];

const n = (x: number) => String(+x.toFixed(2));

/** Lo escrito, si es una cantidad de planchas válida. */
function leer(texto: string): number | string {
  const limpio = texto.trim().replace(",", ".");
  if (!limpio) return "Escribe cuántas planchas se usaron";
  const v = Number(limpio);
  if (!Number.isFinite(v)) return "Escribe un número";
  if (v < 0) return "No pueden ser menos de cero";
  if (v > PLANCHAS_MAXIMAS) return "Son demasiadas planchas";
  if (!hastaDosDecimales(v)) return "Hasta dos decimales";
  return v;
}

/** Una medida en cm, si es válida. */
const medida = (texto: string) => {
  const v = Number(texto.trim().replace(",", "."));
  return texto.trim() && Number.isFinite(v) && v > 0 ? v : null;
};

interface SobranteEnEdicion {
  clave: number;
  largo: string;
  ancho: string;
  ubicacion: string;
  /** A qué almacén se fue. Llega puesto con el almacén donde se cortó. */
  almacenId: string | null;
}

/**
 * Cuántas planchas se usaron de verdad en cada corte. Es lo que se descuenta del
 * stock en Odoo: llega puesto con lo anotado o, si nadie anotó, con lo
 * calculado, y solo se corrige si se usó otra cantidad.
 *
 * Al pasar a Listo se confirman además los pedazos que vuelven al almacén, y a
 * cuál se fue cada uno: llegan propuestos con lo que dejó el cálculo y con el
 * almacén donde se cortó, y se corrigen con la medida real, se quitan, se
 * agregan o se mandan a otro almacén.
 *
 * Lo abre el botón "Listo" (`alPasarAListo`), que mueve el pedido y descuenta, y
 * el detalle del pedido, que solo anota las planchas.
 */
export function DialogoPlanchas({
  abierto,
  alCambiar,
  cortes,
  almacenes = [],
  alPasarAListo,
  claveBorrador,
  retazoMin = 30,
  pendiente,
  alConfirmar,
}: {
  claveBorrador?: string;
  abierto: boolean;
  alCambiar: (abierto: boolean) => void;
  cortes: LineaDePedido[];
  /** Los almacenes, para decir a cuál se fue cada sobrante. */
  almacenes?: Almacen[];
  alPasarAListo?: boolean;
  /** El lado mínimo de un sobrante: con menos, es retazo. */
  retazoMin?: number;
  pendiente: boolean;
  alConfirmar: (planchas: PlanchasAnotadas, sobrantes: SobrantesGuardados) => Promise<Resultado>;
}) {
  const conPiloto = alPasarAListo && cortes.some((l) => l.corte?.sobrantes);
  return (
    <Dialog open={abierto} onOpenChange={alCambiar} triggerId={null}>
      <DialogContent className="flex max-h-[92dvh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{alPasarAListo ? "Pasar a Listo" : "Planchas usadas"}</DialogTitle>
          <DialogDescription>
            {alPasarAListo
              ? conPiloto
                ? "Confirma las planchas que usaste, los sobrantes que guardaste y a qué almacén se fue cada uno: con eso se cierra la producción en Odoo."
                : "Al pasar a Listo, estas planchas se descuentan del stock en Odoo. Corrige la cantidad si usaste otra."
              : "Lo que se descontará del stock en Odoo cuando el pedido pase a Listo."}
          </DialogDescription>
        </DialogHeader>
        {/* Se monta al abrir: así cada vez llega con lo último anotado. */}
        {abierto && (
          <Formulario
            claveBorrador={claveBorrador}
            cortes={cortes}
            almacenes={almacenes}
            alPasarAListo={alPasarAListo}
            retazoMin={retazoMin}
            pendiente={pendiente}
            alConfirmar={async (planchas, sobrantes) => {
              const r = await alConfirmar(planchas, sobrantes);
              if (r.ok) alCambiar(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

const datosLocales = z.object({
  base: z.string(),
  valores: z.array(z.array(z.string())),
  sobrantes: z.array(z.array(z.object({
    clave: z.number(), largo: z.string(), ancho: z.string(), ubicacion: z.string(), almacenId: z.string().nullable(),
  }))),
});

function Formulario({
  claveBorrador,
  cortes,
  almacenes,
  alPasarAListo,
  retazoMin,
  pendiente,
  alConfirmar,
}: {
  claveBorrador?: string;
  cortes: LineaDePedido[];
  almacenes: Almacen[];
  alPasarAListo?: boolean;
  retazoMin: number;
  pendiente: boolean;
  alConfirmar: (planchas: PlanchasAnotadas, sobrantes: SobrantesGuardados) => Promise<void>;
}) {
  // Un campo por corte; si el corte mezcla formatos, uno por formato.
  const porFormato = cortes.map((l) => planchasPorFormatoDe(l));
  const iniciales = cortes.map((l, i) => porFormato[i]?.map((f) => n(f.usadas)) ?? [n(planchasDe(l))]);
  const base = JSON.stringify(cortes.map((l, i) => [l.posicion, l.corte, iniciales[i]]));
  // El formulario se monta solo al abrir el diálogo, ya en el navegador.
  const [local] = useState(() => {
    if (!claveBorrador) return null;
    try {
      const guardado = datosLocales.safeParse(JSON.parse(localStorage.getItem(claveBorrador) ?? "null"));
      if (guardado.success && guardado.data.base === base) return guardado.data;
    } catch { /* El navegador puede bloquear el almacenamiento. */ }
    return null;
  });
  const [valores, setValores] = useState<string[][]>(local?.valores ?? iniciales);
  const [errores, setErrores] = useState<(string | null)[][]>(() => valores.map((vs) => vs.map(() => null)));
  const cambiarValor = (i: number, k: number, v: string) => {
    setValores((prev) => prev.map((vs, j) => (j === i ? vs.map((x, m) => (m === k ? v : x)) : vs)));
    setErrores((prev) => prev.map((es, j) => (j === i ? es.map((x, m) => (m === k ? null : x)) : es)));
  };
  const [sobrantes, setSobrantes] = useState<SobranteEnEdicion[][]>(() =>
    local?.sobrantes ?? cortes.map((l) =>
      alPasarAListo && l.corte?.sobrantes
        ? sobrantesDeCorte(l.corte, retazoMin).map((s, i) => ({
            clave: i + 1,
            largo: n(s.largo),
            ancho: n(s.ancho),
            ubicacion: "",
            almacenId: almacenDeLugar(almacenes, lugarDeCorte(l.corte!))?.id ?? null,
          }))
        : [],
    ),
  );
  useEffect(() => {
    if (!claveBorrador) return;
    try { localStorage.setItem(claveBorrador, JSON.stringify({ base, valores, sobrantes })); }
    catch { /* Todavía se puede confirmar aunque el navegador bloquee el borrador. */ }
  }, [base, claveBorrador, valores, sobrantes]);

  const [errorSobrantes, setErrorSobrantes] = useState<string | null>(null);

  const cambiarSobrante = (i: number, clave: number, cambios: Partial<SobranteEnEdicion>) => {
    setErrorSobrantes(null);
    setSobrantes((prev) =>
      prev.map((lista, j) => (j === i ? lista.map((s) => (s.clave === clave ? { ...s, ...cambios } : s)) : lista)),
    );
  };

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    const leidos = valores.map((vs) => vs.map(leer));
    const nuevos = leidos.map((vs) => vs.map((v) => (typeof v === "string" ? v : null)));
    setErrores(nuevos);
    if (nuevos.some((es) => es.some(Boolean))) return;

    const guardados: SobrantesGuardados = [];
    for (const [i, l] of cortes.entries()) {
      if (!alPasarAListo || !l.corte?.sobrantes) continue;
      const piezas = [];
      for (const s of sobrantes[i]) {
        const largo = medida(s.largo);
        const ancho = medida(s.ancho);
        if (!largo || !ancho) return setErrorSobrantes("Escribe el largo y el ancho de cada sobrante, o quítalo.");
        const m = normalizarMedidas(largo, ancho);
        if (m.ancho < retazoMin) {
          return setErrorSobrantes(`${n(m.largo)}×${n(m.ancho)} es retazo (un lado de menos de ${retazoMin} cm): quítalo.`);
        }
        if (!s.almacenId) return setErrorSobrantes("Elige a qué almacén se fue cada sobrante.");
        piezas.push({ ...m, ubicacion: s.ubicacion.trim() || null, almacenId: s.almacenId });
      }
      guardados.push({ posicion: l.posicion, piezas });
    }
    setErrorSobrantes(null);
    void alConfirmar(
      cortes.map((l, i) => {
        const numeros = leidos[i] as number[];
        const formatos = porFormato[i];
        if (!formatos) return { posicion: l.posicion, planchas: numeros[0] };
        return {
          posicion: l.posicion,
          planchas: Math.round(numeros.reduce((s, x) => s + x, 0) * 100) / 100,
          porFormato: Object.fromEntries(formatos.map((f, k) => [f.codigo, numeros[k]])),
        };
      }),
      guardados,
    );
  };

  return (
    <form onSubmit={enviar} className="flex min-h-0 flex-col gap-4" noValidate>
      <ul className="flex flex-col gap-3 overflow-y-auto">
        {cortes.map((l, i) => {
          const c = l.corte!;
          const piloto = alPasarAListo && c.sobrantes;
          return (
            <li key={l.posicion} className="flex items-start gap-3 rounded-lg border p-3">
              <Layers className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {MODALIDADES[c.modalidad]} · {materialDeCorte(c)}
                  </p>
                  {!porFormato[i] && (
                    <p className="text-muted-foreground text-xs">
                      Plancha de {n(c.formato.ancho)}×{n(c.formato.alto)}{" "}
                      <span className="font-mono">{c.formato.codigo}</span> · calculadas: {n(planchasCalculadas(l))}
                    </p>
                  )}
                  {sobrantesUsados(c).length > 0 && (
                    <p className="text-muted-foreground text-xs">
                      Usa del almacén: <span className="text-foreground font-mono">{sobrantesUsados(c).join(", ")}</span>
                    </p>
                  )}
                </div>
                {porFormato[i] ? (
                  // Combina formatos: cada uno se descuenta de su producto en Odoo.
                  <div className="flex flex-col gap-2">
                    {porFormato[i]!.map((f, k) => (
                      <div key={f.codigo} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <Campo
                          label={`Planchas usadas (${f.codigo})`}
                          error={errores[i][k] ?? undefined}
                          claseEtiqueta="sr-only"
                        >
                          <Input
                            inputMode="decimal"
                            autoFocus={i === 0 && k === 0}
                            className="tnum w-28"
                            value={valores[i][k]}
                            aria-invalid={!!errores[i][k]}
                            onChange={(e) => cambiarValor(i, k, e.target.value)}
                          />
                        </Campo>
                        <span className="text-muted-foreground text-xs">
                          de {n(f.ancho)}×{n(f.alto)} <span className="font-mono">{f.codigo}</span> · calculadas:{" "}
                          {n(f.calculadas)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <Campo
                    label={`Planchas usadas (${c.formato.codigo})`}
                    error={errores[i][0] ?? undefined}
                    claseEtiqueta="sr-only"
                  >
                    <Input
                      inputMode="decimal"
                      autoFocus={i === 0}
                      className="tnum w-28"
                      value={valores[i][0]}
                      aria-invalid={!!errores[i][0]}
                      onChange={(e) => cambiarValor(i, 0, e.target.value)}
                    />
                  </Campo>
                )}

                {piloto && (
                  <fieldset className="flex flex-col gap-2 border-t pt-2">
                    <legend className="text-xs font-medium">Sobrantes que vuelven al almacén</legend>
                    {sobrantes[i].length === 0 && (
                      <p className="text-muted-foreground text-xs">Ninguno: todo lo que sobró es retazo.</p>
                    )}
                    {sobrantes[i].map((s, k) => (
                      <div key={s.clave} className="flex flex-wrap items-end gap-2" role="group" aria-label={`Sobrante ${k + 1}`}>
                        <Campo label="Largo" className="w-20">
                          <Input
                            inputMode="decimal"
                            className="tnum"
                            value={s.largo}
                            onChange={(e) => cambiarSobrante(i, s.clave, { largo: e.target.value })}
                          />
                        </Campo>
                        <Campo label="Ancho" className="w-20">
                          <Input
                            inputMode="decimal"
                            className="tnum"
                            value={s.ancho}
                            onChange={(e) => cambiarSobrante(i, s.clave, { ancho: e.target.value })}
                          />
                        </Campo>
                        <Campo grupo label="Se fue a" className="w-40">
                          <SelectorAlmacen
                            almacenes={almacenes}
                            valor={s.almacenId}
                            alCambiar={(id) => cambiarSobrante(i, s.clave, { almacenId: id })}
                            etiqueta={`Almacén del sobrante ${k + 1}`}
                          />
                        </Campo>
                        <Campo label="Ubicación" className="min-w-28 flex-1">
                          <Input
                            value={s.ubicacion}
                            maxLength={80}
                            placeholder="Rack 2"
                            onChange={(e) => cambiarSobrante(i, s.clave, { ubicacion: e.target.value })}
                          />
                        </Campo>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Quitar el sobrante ${k + 1}`}
                          onClick={() =>
                            setSobrantes((prev) => prev.map((lista, j) => (j === i ? lista.filter((x) => x.clave !== s.clave) : lista)))
                          }
                        >
                          <X className="size-4" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="self-start gap-1.5"
                      onClick={() =>
                        setSobrantes((prev) =>
                          prev.map((lista, j) =>
                            j === i
                              ? [
                                  ...lista,
                                  {
                                    clave: Math.max(0, ...lista.map(s => s.clave)) + 1,
                                    largo: "",
                                    ancho: "",
                                    ubicacion: "",
                                    almacenId: almacenDeLugar(almacenes, lugarDeCorte(c))?.id ?? null,
                                  },
                                ]
                              : lista,
                          ),
                        )
                      }
                    >
                      <Plus className="size-3.5" />
                      Agregar sobrante
                    </Button>
                  </fieldset>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {errorSobrantes && (
        <p role="alert" className="text-destructive text-sm">
          {errorSobrantes}
        </p>
      )}

      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Cancelar</DialogClose>
        <Button type="submit" disabled={pendiente}>
          {pendiente ? "Guardando…" : alPasarAListo ? "Pasar a Listo" : "Guardar"}
        </Button>
      </DialogFooter>
    </form>
  );
}
