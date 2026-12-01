import { carrilesDe, esExterno, nombreActor } from "@/lib/biblioteca/consultas";
import type { Paso, Subproceso } from "@/lib/biblioteca/tipos";
import { cn } from "@/lib/utils";

/**
 * El diagrama de carriles (swimlane) de un subproceso, armado desde sus pasos:
 * una fila por quien participa, una columna por paso y una flecha de cada paso al
 * siguiente. No se dibuja a mano: si cambian los pasos, cambia el diagrama.
 *
 * Las cajas van en HTML (el texto se parte solo) y las flechas en un SVG debajo,
 * con las mismas medidas. En el celular el lienzo se desplaza de lado y los
 * nombres de los carriles quedan fijos a la izquierda.
 */

const ETIQUETA = 112; // ancho de la columna de nombres
const COLUMNA = 164; // ancho por paso
const CARRIL = 92; // alto de cada carril
const CAJA_W = 136;
const CAJA_H = 64;

export function DiagramaCarriles({ subproceso }: { subproceso: Subproceso }) {
  const carriles = carrilesDe(subproceso);
  const pasos = subproceso.pasos;
  const ancho = ETIQUETA + pasos.length * COLUMNA + 8;
  const alto = carriles.length * CARRIL;

  const posicion = (i: number) => {
    const fila = carriles.indexOf(pasos[i].actor);
    return {
      x: ETIQUETA + i * COLUMNA + (COLUMNA - CAJA_W) / 2,
      y: fila * CARRIL + (CARRIL - CAJA_H) / 2,
    };
  };

  return (
    <figure className="bg-card overflow-hidden rounded-xl border [print-color-adjust:exact]">
      <div className="overflow-x-auto">
        <div className="relative" style={{ width: ancho, height: alto }}>
          {/* Carriles */}
          {carriles.map((c, f) => (
            <div
              key={c}
              className={cn("absolute inset-x-0 border-b last:border-b-0", f % 2 === 1 && "bg-muted/35")}
              style={{ top: f * CARRIL, height: CARRIL }}
            >
              <div
                className="bg-card sticky left-0 z-20 flex h-full flex-col justify-center border-r px-2.5"
                style={{ width: ETIQUETA }}
              >
                <span className="text-xs leading-tight font-medium text-balance">{nombreActor(c)}</span>
                {esExterno(c) && <span className="text-muted-foreground text-2xs">Externo</span>}
              </div>
            </div>
          ))}

          {/* Flechas */}
          <svg className="text-muted-foreground pointer-events-none absolute inset-0" width={ancho} height={alto} aria-hidden>
            <defs>
              <marker id={`punta-${subproceso.codigo}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
              </marker>
            </defs>
            {pasos.slice(1).map((_, k) => {
              const a = posicion(k);
              const b = posicion(k + 1);
              const x1 = a.x + CAJA_W;
              const y1 = a.y + CAJA_H / 2;
              const x2 = b.x - 1;
              const y2 = b.y + CAJA_H / 2;
              const medio = (x1 + x2) / 2;
              const d = y1 === y2 ? `M${x1},${y1} H${x2}` : `M${x1},${y1} H${medio} V${y2} H${x2}`;
              return (
                <path
                  key={k}
                  d={d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.25}
                  markerEnd={`url(#punta-${subproceso.codigo})`}
                />
              );
            })}
          </svg>

          {/* Pasos */}
          {pasos.map((p, i) => {
            const { x, y } = posicion(i);
            return (
              <a
                key={i}
                href={`#paso-${subproceso.codigo}-${i + 1}`}
                className="group absolute z-10"
                style={{ left: x, top: y, width: CAJA_W, height: CAJA_H }}
                title={p.detalle ?? p.accion}
              >
                <Caja paso={p} n={i + 1} />
              </a>
            );
          })}
        </div>
      </div>
      <figcaption className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 border-t px-3 py-2 text-2xs">
        <Leyenda forma="rounded-full">Inicio / fin</Leyenda>
        <Leyenda forma="rounded-sm">Tarea</Leyenda>
        <Leyenda forma="decision">Decisión</Leyenda>
        <span>Toca un paso para ver su detalle.</span>
      </figcaption>
    </figure>
  );
}

/** La forma de la decisión: un hexágono alargado, que deja más lugar al texto que un rombo. */
const HEXAGONO = "polygon(10% 0, 90% 0, 100% 50%, 90% 100%, 10% 100%, 0 50%)";

function Caja({ paso, n }: { paso: Paso; n: number }) {
  const tipo = paso.tipo ?? "tarea";
  const texto = (
    <>
      <span
        className={cn(
          "text-muted-foreground text-2xs absolute font-mono",
          tipo === "tarea" ? "top-1 left-2" : tipo === "decision" ? "top-1 left-1/2 -translate-x-1/2" : "top-1/2 left-3 -translate-y-1/2",
        )}
      >
        {n}
      </span>
      <span className="line-clamp-3 text-center text-xs leading-tight font-medium text-balance">{paso.accion}</span>
      {paso.porValidar && (
        <span className="bg-st-en_transito absolute top-1.5 right-1.5 size-1.5 rounded-full" title="Por validar" />
      )}
    </>
  );

  if (tipo === "decision") {
    return (
      <span
        className="bg-st-en_transito group-hover:bg-st-en_transito/80 block size-full p-[1.5px]"
        style={{ clipPath: HEXAGONO }}
      >
        <span
          className="bg-st-en_transito-soft relative flex size-full items-center justify-center px-5"
          style={{ clipPath: HEXAGONO }}
        >
          {texto}
        </span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "group-hover:border-primary relative flex size-full items-center justify-center border px-3 shadow-xs transition-colors",
        tipo === "tarea" ? "bg-card rounded-md" : "bg-primary/10 border-primary/50 rounded-full pr-4 pl-7",
      )}
    >
      {texto}
    </span>
  );
}

function Leyenda({ forma, children }: { forma: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {forma === "decision" ? (
        <span className="bg-st-en_transito inline-block h-2.5 w-4" style={{ clipPath: HEXAGONO }} />
      ) : (
        <span className={cn("border-foreground/50 inline-block h-2.5 w-4 border", forma)} />
      )}
      {children}
    </span>
  );
}
