"use client";

import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { Campo } from "@/components/ui/campo";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { BuscarAccesorio } from "@/components/cotizaciones/buscar-accesorio";
import { guardarFicha, leerFichas, sugerirFactor } from "@/app/(app)/costos-precios/taller-acciones";
import {
  costearLaser,
  costearLote,
  tarifaLaserNeta,
  esquemaLaser,
  esquemaLote,
  type Laser,
  type Lote,
  type Ficha,
} from "@/lib/costeo-taller";
import type { DatosCostosPrecios } from "@/lib/costos-servidor";
import { sinIgv } from "@/lib/costeo";
import { money } from "@/lib/formato";

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="bg-card rounded-xl border p-4">
      <h3 className="mb-3 font-semibold">{titulo}</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

function Numero({
  label,
  valor,
  cambiar,
}: {
  label: string;
  valor: number | null;
  cambiar: (v: number | null) => void;
}) {
  return (
    <Campo label={label}>
      <Input
        type="number"
        step="any"
        min="0"
        value={valor ?? ""}
        onChange={(e) => cambiar(Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : null)}
      />
    </Campo>
  );
}

function Resumen({ lineas }: { lineas: [string, number | null][] }) {
  return (
    <dl aria-live="polite" className="bg-muted/30 grid gap-3 rounded-xl border p-4 sm:grid-cols-3">
      {lineas.map(([label, valor]) => (
        <div key={label}>
          <dt className="text-muted-foreground text-xs">{label}</dt>
          <dd className="tnum font-semibold">{valor === null ? "Pendiente" : money(valor)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Archivo({ tipo, ficha, alAbrir }: { tipo: Ficha["tipo"]; ficha?: Ficha; alAbrir: (f: Ficha) => void }) {
  const [lista, setLista] = useState<Awaited<ReturnType<typeof leerFichas>> | null>(null);
  const [pendiente, iniciar] = useTransition();
  const abrir = () =>
    iniciar(async () => {
      try {
        setLista(await leerFichas(tipo));
      } catch {
        toast.error("No se pudieron cargar los costeos guardados.");
      }
    });
  const guardar = () =>
    iniciar(async () => {
      if (!ficha) return;
      try {
        await guardarFicha(ficha);
        setLista(null);
        toast.success("Costeo guardado");
      } catch {
        toast.error("No se pudo guardar el costeo. Conservamos tus datos en pantalla.");
      }
    });
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button disabled={!ficha || pendiente} onClick={guardar}>
        Guardar costeo
      </Button>
      <Button variant="outline" disabled={pendiente} onClick={abrir}>
        Ver costeos guardados
      </Button>
      {lista &&
        (lista.length ? (
          <select
            aria-label="Abrir costeo guardado"
            className="rounded-md border p-2"
            value=""
            onChange={(e) => {
              const fila = lista.find((f) => f.id === e.target.value);
              if (fila) alAbrir(fila.ficha);
            }}
          >
            <option value="">Abrir uno de los últimos 100 costeos…</option>
            {lista.map((f) => (
              <option key={f.id} value={f.id}>
                {f.ficha.tipo === "laser" ? f.ficha.mes : f.ficha.nombre} ·{" "}
                {new Date(f.fecha).toLocaleString("es-PE", { timeZone: "America/Lima" })}
              </option>
            ))}
          </select>
        ) : (
          <span>Aún no hay costeos guardados.</span>
        ))}
    </div>
  );
}

type Medidas<T> = { [K in keyof T]: T[K] extends number ? number | null : T[K] };
export function CosteoLaser({ mes }: { mes: string }) {
  const [v, set] = useState<Medidas<Laser>>({
    tipo: "laser",
    mes,
    minutosVendidos: null,
    ingreso: null,
    minutosOperario: null,
    costoLaboral: null,
    horasProductivas: null,
    kwh: null,
    precioKwh: null,
    mantenimiento: null,
    consumibles: null,
    desgaste: null,
  });
  function campo(k: Exclude<keyof Laser, "tipo" | "mes">, label: string) {
    return <Numero label={label} valor={v[k]} cambiar={(n) => set((p) => ({ ...p, [k]: n }))} />;
  }
  const ficha = esquemaLaser.safeParse(v).data;
  const r = ficha && costearLaser(ficha);
  return (
    <div className="grid max-w-5xl gap-4">
      <h2 className="text-lg font-semibold">Costo del corte láser</h2>
      <p>Usa datos del mismo mes, en soles sin IGV. Ingresa cero en los gastos que no correspondan.</p>
      <Grupo titulo="Producción y ventas">
        <Campo label="Mes">
          <Input type="month" value={v.mes} onChange={(e) => set({ ...v, mes: e.target.value })} />
        </Campo>
        {campo("minutosVendidos", "Minutos de corte vendidos")}
        {campo("ingreso", "Venta neta del servicio de corte (S/)")}
      </Grupo>
      <Grupo titulo="Mano de obra">
        {campo("costoLaboral", "Costo laboral mensual por operario (S/)")}
        {campo("horasProductivas", "Horas productivas por operario en el mes")}
        {campo("minutosOperario", "Minutos-persona de preparación, atención y descarga")}
      </Grupo>
      <Grupo titulo="Equipo y electricidad">
        {campo("kwh", "Consumo del láser y auxiliares (kWh)")}
        {campo("precioKwh", "Tarifa eléctrica (S/ por kWh)")}
        {campo("mantenimiento", "Mantenimiento del mes (S/)")}
        {campo("consumibles", "Consumibles del mes (S/)")}
        {campo("desgaste", "Depreciación o alquiler del mes (S/)")}
      </Grupo>
      {r ? (
        <Resumen
          lineas={[
            ["Mano de obra", r.manoObra],
            ["Electricidad", r.energia],
            ["Costo mensual", r.total],
            ["Costo por minuto vendido", r.porMinuto],
            ["Ingreso por minuto vendido", r.ventaMinuto],
            ["Diferencia por minuto", r.diferencia],
          ]}
        />
      ) : (
        <p role="status">
          Completa el mes y los importes. Los minutos vendidos, horas productivas y tarifas deben ser positivos.
        </p>
      )}
      <Archivo
        tipo="laser"
        ficha={ficha}
        alAbrir={(f) => {
          if (f.tipo === "laser") set(f);
        }}
      />
    </div>
  );
}

type Material = Lote["planchas"][number];
const insumoVacio = (): Material => ({ nombre: "", precio: 0, cantidad: 1 });

export function CosteoLote({ datos, laser }: { datos: DatosCostosPrecios; laser: { costoPorMinuto: number; igvPct: number } }) {
  const [v, set] = useState<Medidas<Omit<Lote, "tarifaLaser" | "igv">>>({
    tipo: "lote",
    nombre: "",
    detalle: "",
    unidades: 1,
    planchas: [insumoVacio()],
    accesorios: [],
    minutosLaser: 0,
    costoMinLaser: null,
    costoMateriales: null,
    preparacion: 0,
    doblado: 0,
    pegado: 0,
    montaje: 0,
    tarifaOperario: 0,
    encendido: 0,
    tarifaDoblador: 0,
    ml: 0,
    costoMl: 0,
    otros: 0,
    factor: 2,
  });
  const [historico, setHistorico] = useState<Pick<Lote, "tarifaLaser" | "igv"> | null>(null);
  const vigentes = { tarifaLaser: tarifaLaserNeta(laser, datos.config.igvPct), igv: datos.config.igvPct };
  const tarifas = historico ?? vigentes;
  const [buscando, buscar] = useState(false);
  const [mesesLaser, setMesesLaser] = useState<Laser[]>([]);
  const [sugerencia, sugerir] = useState<{ factor: number; motivo: string; detalle: string } | null>(null);
  const [pendiente, iniciar] = useTransition();
  const cambiar = <K extends keyof typeof v>(k: K, valor: (typeof v)[K]) => set((p) => ({ ...p, [k]: valor }));
  function campo(k: Exclude<keyof typeof v, "tipo" | "nombre" | "detalle" | "planchas" | "accesorios">, label: string) {
    return <Numero label={label} valor={v[k]} cambiar={(n) => cambiar(k, n)} />;
  }
  const netoOdoo = (precio: number) => sinIgv(precio, datos.config);
  function materiales(k: "planchas" | "accesorios") {
    const actualizar = (i: number, cambio: Partial<Material>) =>
      cambiar(
        k,
        v[k].map((p, j) => (i === j ? { ...p, ...cambio } : p)),
      );
    return (
      <section className="bg-card grid gap-3 rounded-xl border p-4">
        <h3 className="font-semibold">{k === "planchas" ? "Planchas del lote" : "Accesorios por producto"}</h3>
        {v[k].map((p, i) => (
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
            <Campo label={k === "planchas" ? "Plancha o material" : "Accesorio"}>
              <Input value={p.nombre} onChange={(e) => actualizar(i, { nombre: e.target.value })} />
            </Campo>
            <Numero
              label={k === "planchas" ? "Planchas o fracción por lote" : "Cantidad por producto"}
              valor={p.cantidad || null}
              cambiar={(n) => actualizar(i, { cantidad: n ?? 0 })}
            />
            <Numero
              label="Venta unitaria sin IGV (S/)"
              valor={p.precio || null}
              cambiar={(n) => actualizar(i, { precio: n ?? 0 })}
            />
            <Button
              variant="outline"
              onClick={() =>
                cambiar(
                  k,
                  v[k].filter((_, j) => j !== i),
                )
              }
            >
              Quitar
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {k === "planchas" ? (
            <select
              aria-label="Agregar plancha de Odoo"
              className="max-w-full rounded-md border p-2"
              value=""
              onChange={(e) => {
                const p = datos.filas.find((f) => f.codigo === e.target.value);
                if (p?.precio)
                  cambiar(k, [
                    ...v[k].filter((m) => m.nombre || m.precio),
                    { nombre: p.codigo + " · " + p.material + " " + p.titulo, cantidad: 1, precio: netoOdoo(p.precio) },
                  ]);
              }}
            >
              <option value="">Agregar plancha de Odoo…</option>
              {datos.filas
                .filter((f) => f.precio && f.precio > 0)
                .map((f) => (
                  <option key={f.codigo} value={f.codigo}>
                    {f.codigo} · {f.material} {f.titulo}
                  </option>
                ))}
            </select>
          ) : (
            <Button variant="outline" onClick={() => buscar(true)}>
              Buscar accesorio en Odoo
            </Button>
          )}
          <Button variant="outline" onClick={() => cambiar(k, [...v[k], insumoVacio()])}>
            Agregar a mano
          </Button>
        </div>
      </section>
    );
  }
  const validacion = esquemaLote.safeParse({ ...v, ...tarifas });
  const ficha = validacion.data;
  const r = ficha && costearLote(ficha);
  return (
    <div className="grid max-w-5xl gap-4">
      <h2 className="text-lg font-semibold">Costeo de producto terminado</h2>
      <Grupo titulo="Producto y lote">
        <Campo label="Nombre del producto">
          <Input maxLength={160} value={v.nombre} onChange={(e) => cambiar("nombre", e.target.value)} />
        </Campo>
        {campo("unidades", "Unidades vendibles del lote")}
        <p>IGV de la venta: {tarifas.igv}%</p>
      </Grupo>
      {materiales("planchas")}
      {materiales("accesorios")}
      <BuscarAccesorio
        abierto={buscando}
        alCambiar={buscar}
        ruta="/api/cotizaciones/buscar/productos"
        alAgregar={(p) =>
          cambiar("accesorios", [...v.accesorios, { nombre: p.nombre, precio: netoOdoo(p.precio), cantidad: 1 }])
        }
      />
      <Grupo titulo="Corte láser a tarifa de venta">
        {campo("minutosLaser", "Minutos de láser vendidos al lote")}
        <p>Tarifa neta aplicada: S/ {tarifas.tarifaLaser.toLocaleString("es-PE", { maximumFractionDigits: 5 })}/min</p>
        {historico && <Button variant="outline" onClick={() => setHistorico(null)}>Usar tarifa e IGV vigentes</Button>}
      </Grupo>
      <Grupo titulo="Transformación">
        {campo("preparacion", "Preparación del lote (min-persona)")}
        {campo("doblado", "Doblado por unidad (min-persona)")}
        {campo("pegado", "Pegado por unidad (min-persona)")}
        {campo("montaje", "Montaje y acabado por unidad (min-persona)")}
        {campo("tarifaOperario", "Costo de mano de obra (S/ por hora)")}
        {campo("encendido", "Doblador encendido, incluido precalentamiento (min por lote)")}
        {campo("tarifaDoblador", "Costo del doblador encendido (S/ por hora)")}
        {campo("ml", "Pegamento por unidad (ml)")}
        {campo("costoMl", "Costo del pegamento (S/ por ml)")}
        {campo("otros", "Otros costos del lote, incluido embalaje (S/)")}
      </Grupo>
      <Grupo titulo="Complejidad de fabricación">
        {campo("factor", "Factor de transformación (2 a 3)")}
        <Campo label="Detalle para la sugerencia">
          <Input
            maxLength={1000}
            placeholder="Tolerancias, uniones, prototipo…"
            value={v.detalle}
            onChange={(e) => {
              cambiar("detalle", e.target.value);
              sugerir(null);
            }}
          />
        </Campo>
        <Button
          variant="outline"
          disabled={pendiente || v.detalle.trim().length < 3}
          onClick={() =>
            iniciar(async () => {
              try {
                sugerir({ ...(await sugerirFactor(v.detalle)), detalle: v.detalle });
              } catch {
                toast.error("No se obtuvo una sugerencia. Puedes ingresar el factor a mano.");
              }
            })
          }
        >
          Sugerir factor con IA
        </Button>
        {sugerencia && sugerencia.detalle === v.detalle && (
          <div className="sm:col-span-2">
            <p>{sugerencia.motivo}</p>
            <Button
              variant="outline"
              onClick={() => {
                cambiar("factor", sugerencia.factor);
                sugerir(null);
              }}
            >
              Usar factor {sugerencia.factor}
            </Button>
          </div>
        )}
      </Grupo>
      <Grupo titulo="Costo interno del lote (opcional para cotizar)">
        {campo("costoMateriales", "Costo real total de planchas y accesorios (S/)")}
        {campo("costoMinLaser", "Costo interno por minuto vendido de láser (S/)")}
        <Button
          variant="outline"
          disabled={pendiente}
          onClick={() =>
            iniciar(async () => {
              try {
                const filas = await leerFichas("laser");
                setMesesLaser(filas.flatMap((f) => (f.ficha.tipo === "laser" ? [f.ficha] : [])));
                if (!filas.length) toast.info("Guarda primero un costeo de corte láser.");
              } catch {
                toast.error("No se pudieron cargar los costos del láser.");
              }
            })
          }
        >
          Usar una medición de láser
        </Button>
        {mesesLaser.length > 0 && (
          <select
            aria-label="Elegir medición de láser"
            className="rounded-md border p-2"
            value=""
            onChange={(e) => {
              const mes = mesesLaser[Number(e.target.value)];
              if (mes) cambiar("costoMinLaser", costearLaser(mes).porMinuto);
              setMesesLaser([]);
            }}
          >
            <option value="">Elegir medición…</option>
            {mesesLaser.map((m, i) => (
              <option key={i} value={i}>
                {m.mes} · {money(costearLaser(m).porMinuto)}/min
              </option>
            ))}
          </select>
        )}
      </Grupo>
      {r ? (
        <Resumen
          lineas={[
            ["Venta de planchas", r.planchas],
            ["Venta de accesorios", r.accesorios],
            ["Venta de corte láser", r.laser],
            ["Mano de obra", r.manoObra],
            ["Doblador", r.doblador],
            ["Pegamento", r.adhesivo],
            ["Costo de transformación", r.transformacion],
            ["Transformación × factor", r.neto - r.planchas - r.accesorios - r.laser],
            ["Costo interno del lote", r.costo],
            ["Venta neta del lote", r.neto],
            ["Total del lote con IGV", r.total],
            ["Precio por unidad con IGV", r.unitario],
          ]}
        />
      ) : (
        <p role="status">
          {validacion.error?.issues.find((i) => i.code === "custom")?.message ??
            "Completa el nombre, las cantidades y los precios. Verifica que las unidades sean enteras y el factor esté entre 2 y 3."}
        </p>
      )}
      <Archivo
        tipo="lote"
        ficha={ficha}
        alAbrir={(f) => {
          if (f.tipo === "lote") {
            const { tarifaLaser, igv, ...lote } = f;
            set(lote);
            setHistorico({ tarifaLaser, igv });
            sugerir(null);
          }
        }}
      />
    </div>
  );
}
