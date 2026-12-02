/** Validaciones de formato compartidas entre el navegador y el servidor. */

/** Dígito verificador del RUC peruano (módulo 11). */
export function rucValido(ruc: string) {
  if (!/^(10|15|17|20)\d{9}$/.test(ruc)) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((s, p, i) => s + p * Number(ruc[i]), 0);
  const dv = (11 - (suma % 11)) % 10;
  return dv === Number(ruc[10]);
}

/** Devuelve un mensaje de error, o null si el documento es válido. */
export function validarDocumento(tipo: "DNI" | "RUC" | "CE", numero: string): string | null {
  const n = numero.trim();
  if (tipo === "DNI") return /^\d{8}$/.test(n) ? null : "El DNI debe tener 8 dígitos.";
  if (tipo === "RUC") return rucValido(n) ? null : "El RUC no es válido (11 dígitos, empieza con 10, 15, 17 o 20).";
  return /^[A-Za-z0-9]{8,12}$/.test(n) ? null : "El carné de extranjería debe tener entre 8 y 12 caracteres.";
}
