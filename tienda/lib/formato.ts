const pen = new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN", minimumFractionDigits: 2 });

/** S/ 1 234,50 — siempre en soles peruanos. */
export const soles = (x: number) => pen.format(x);

export const mm = (x: number) => `${Number.isInteger(x) ? x : x.toFixed(1).replace(".", ",")} mm`;

export const fecha = (iso: string) =>
  new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

export const fechaCorta = (iso: string) =>
  new Intl.DateTimeFormat("es-PE", { day: "numeric", month: "short" }).format(new Date(iso));

/** Fecha estimada de entrega en días hábiles desde hoy. */
export function fechaEntrega(diasHabiles: number, desde = new Date()) {
  const d = new Date(desde);
  let n = 0;
  while (n < diasHabiles) {
    d.setDate(d.getDate() + 1);
    const dow = d.getDay();
    if (dow !== 0 && dow !== 6) n++;
  }
  return new Intl.DateTimeFormat("es-PE", { weekday: "long", day: "numeric", month: "long" }).format(d);
}
