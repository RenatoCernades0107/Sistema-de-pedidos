export const TIPOS_DOCUMENTO_VENTA = {
  boleta_factura: "Boleta/Factura",
  nota_venta: "Nota de venta",
} as const;

export type TipoDocumentoVenta = keyof typeof TIPOS_DOCUMENTO_VENTA;

export const DESTINOS_COBRO_NOTA = {
  caja: "Caja",
  zarela: "Zarela",
  clever: "Clever",
} as const;

export type DestinoCobroNota = keyof typeof DESTINOS_COBRO_NOTA;

export const LIMITE_NOTA_VENTA = 1000;
export const ERROR_LIMITE_NOTA_VENTA = "El total de la nota de venta no puede superar S/ 1,000.00.";
