import { ejecutar } from "./rpc";

export const DISTRITOS_PERU = "l10n_pe.res.city.district";

export async function buscarDistritoPorUbigeo(ubigeo: string) {
  const [distrito] = await ejecutar<{ id: number; city_id: unknown }[]>(
    DISTRITOS_PERU,
    "search_read",
    [[["code", "=", ubigeo]]],
    { fields: ["city_id"], limit: 1 },
  );
  return distrito;
}
