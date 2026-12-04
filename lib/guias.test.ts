import { describe, expect, it } from "vitest";
import {
  botonesDeArch,
  botonesDeGuia,
  camposDeGuia,
  camposDeReferencia,
  estadoSunatDe,
  notaDeGuia,
  kgDePlancha,
  opcionDeSeleccion,
  pesoDeLineas,
  referenciaDeComprobante,
  type MetaCampo,
} from "./guias";

/** La pestaña «Personalización Peruana» como se ve en la entrega A2/OUT/00369. */
const META: Record<string, MetaCampo> = {
  name: { type: "char", string: "Referencia" },
  note: { type: "html", string: "Nota" },
  origin: { type: "char", string: "Documento origen" },
  x_es_guia: { type: "boolean", string: "Es Guía Electrónica" },
  x_guia_id: { type: "many2one", string: "Guía electrónica", relation: "x.sunat.guia" },
  x_respuesta: { type: "text", string: "Respuesta" },
  x_sunat_nota: { type: "text", string: "Sunat nota" },
  x_codigo_error: { type: "char", string: "Codigo de error" },
  x_estado: {
    type: "selection",
    string: "Estado de Guía SUNAT",
    selection: [["draft", "Borrador"], ["accepted", "Aceptado"], ["rejected", "Rechazado"]],
  },
  x_fecha_emision: { type: "date", string: "Fecha emisión" },
  x_fecha_traslado: { type: "date", string: "Fecha traslado" },
  x_m1: { type: "boolean", string: "Transporte con vehículo M1 o L?" },
  x_modo: { type: "selection", string: "Modo de transporte", selection: [["01", "Transporte público"], ["02", "Transporte privado"]] },
  x_modalidad: { type: "selection", string: "Modalidad del traslado", selection: [["01", "VENTA"], ["04", "TRASLADO ENTRE ESTABLECIMIENTOS"]] },
  x_programada: { type: "boolean", string: "Transferencia programada" },
  x_peso: { type: "float", string: "Peso bruto" },
  x_referencias: { type: "one2many", string: "Documento de Referencia", relation: "x.guia.referencia" },
};

describe("camposDeGuia", () => {
  it("reconoce cada campo por su etiqueta", () => {
    expect(camposDeGuia(META)).toEqual({
      esGuia: "x_es_guia",
      guia: "x_guia_id",
      estadoSunat: "x_estado",
      respuesta: "x_respuesta",
      codigoError: "x_codigo_error",
      notaSunat: "x_sunat_nota",
      fechaEmision: "x_fecha_emision",
      fechaTraslado: "x_fecha_traslado",
      modalidad: "x_modalidad",
      programada: "x_programada",
      pesoBruto: "x_peso",
      vehiculoM1: "x_m1",
      modoTransporte: "x_modo",
      referencias: "x_referencias",
    });
  });

  it("reconoce la fecha de entrega de bienes al transportista aparte de la de traslado", () => {
    const meta = {
      ...META,
      x_fecha_entrega: { type: "date", string: "Fecha de entrega de bienes al transportista" },
    };
    const c = camposDeGuia(meta);
    expect(c.fechaEntregaTransportista).toBe("x_fecha_entrega");
    expect(c.fechaTraslado).toBe("x_fecha_traslado");
  });

  it("respeta el nombre técnico fijado en la configuración", () => {
    const meta = { ...META, otro_peso: { type: "float", string: "Peso (kg)" } };
    expect(camposDeGuia(meta, { pesoBruto: "otro_peso" }).pesoBruto).toBe("otro_peso");
  });

  it("no confunde «Guía electrónica» con el booleano «Es Guía Electrónica»", () => {
    const c = camposDeGuia(META);
    expect(c.esGuia).not.toBe(c.guia);
  });
});

describe("camposDeReferencia", () => {
  it("encuentra el tipo y el número de la línea", () => {
    expect(
      camposDeReferencia({
        id: { type: "integer", string: "ID" },
        picking_id: { type: "many2one", string: "Entrega" },
        x_tipo: { type: "selection", string: "Tipo de documento" },
        x_documento: { type: "char", string: "Documento" },
      }),
    ).toEqual({ tipo: "x_tipo", numero: "x_documento" });
  });
});

describe("botones", () => {
  const arch = `<form><header>
    <button name="button_validate" string="Validar" type="object"/>
    <button name="action_generar_guia" string="Generar Guía Electronica" type="object" class="oe_highlight"/>
    <button name="%(report_x)d" string="Imprimir" type="action"/>
    <button name="action_generar_pdf" string="Generar PDF" type="object"/>
  </header><sheet><button name="action_enviar_sunat" type="object" string="Enviar a SUNAT"/></sheet></form>`;

  it("lee nombre, texto y tipo de cada botón", () => {
    expect(botonesDeArch(arch)).toContainEqual({ nombre: "action_enviar_sunat", etiqueta: "Enviar a SUNAT", tipo: "object" });
  });

  it("reconoce generar, enviar y PDF", () => {
    expect(botonesDeGuia(botonesDeArch(arch))).toEqual({
      generar: "action_generar_guia",
      enviar: "action_enviar_sunat",
      pdf: "action_generar_pdf",
    });
  });
});

describe("datos de la guía", () => {
  it("saca el número del comprobante de su nombre en Odoo", () => {
    expect(referenciaDeComprobante("FAC F010-00038699")).toEqual({ tipo: "FACTURA", numero: "F010-00038699" });
    expect(referenciaDeComprobante("BOL B001-45")).toEqual({ tipo: "BOLETA", numero: "B001-00000045" });
    expect(referenciaDeComprobante(null)).toBeNull();
    expect(referenciaDeComprobante("S04869")).toBeNull();
  });

  it("arma la nota como la escriben a mano", () => {
    expect(
      notaDeGuia({
        agencia: "Selva",
        departamento: "Junín",
        provincia: "Chanchamayo",
        distrito: "Pichanaqui",
        personaQueRecoge: "Edgar Goñi",
        tipoDocumento: "DNI",
        numeroDocumento: "12345678",
        telefono: null,
      }),
    ).toBe("AGENCIA SELVA - Destino : PICHANAQUI / CHANCHAMAYO / JUNÍN Recoge Edgar Goñi DNI 12345678");
  });

  it("no repite el destino cuando provincia y departamento se llaman igual", () => {
    expect(
      notaDeGuia({
        agencia: "Shalom",
        departamento: "Cusco",
        provincia: "Cusco",
        distrito: null,
        personaQueRecoge: null,
        tipoDocumento: "DNI",
        numeroDocumento: null,
        telefono: null,
      }),
    ).toBe("AGENCIA SHALOM - Destino : CUSCO");
  });

  it("elige la opción de una selección por su etiqueta", () => {
    expect(opcionDeSeleccion(META.x_modalidad.selection, "VENTA")).toBe("01");
    expect(opcionDeSeleccion(META.x_modo.selection, "Transporte privado")).toBe("02");
    expect(opcionDeSeleccion(META.x_modo.selection, "privado")).toBe("02");
    expect(opcionDeSeleccion(META.x_modo.selection, "aéreo")).toBeNull();
  });

  it("traduce el estado de SUNAT", () => {
    expect(estadoSunatDe("Aceptado", true)).toBe("aceptada");
    expect(estadoSunatDe("Rechazado", true)).toBe("rechazada");
    expect(estadoSunatDe(null, true)).toBe("pendiente");
    expect(estadoSunatDe("Aceptado", false)).toBe("sin_guia");
  });
});

describe("peso: espesor × ancho × largo × densidad", () => {
  it("una plancha de acrílico de 3 mm de 122×244 cm pesa ~10.6 kg", () => {
    expect(Math.round(kgDePlancha(3, 122, 244, 1.19) * 100) / 100).toBe(10.63);
  });

  const catalogo = [
    { material: "Acrílico ECO", espesorMm: 3, formatos: [{ id: "f", codigo: "ACR-3", anchoCm: 122, largoCm: 244, porVerificar: false, nota: null, activo: true }] },
  ];
  const densidades = { "Acrílico ECO": 1.19 };
  const corte = (material: string) => ({
    version: 1 as const,
    grupoId: "g",
    material,
    color: "Cristal",
    espesorMm: 5,
    piezas: [
      { ancho: 50, alto: 40, cantidad: 4 },
      { ancho: 10, alto: 10, cantidad: 0 },
    ],
  });

  it("pesa las piezas de un corte, las planchas enteras por su formato y deja lo demás para Odoo", () => {
    const r = pesoDeLineas(
      [
        { productoId: 1, nombre: "Corte", codigo: "ACR-3", cantidad: 1, corte: corte("Acrílico ECO") as never, terminado: null },
        { productoId: 2, nombre: "Plancha", codigo: "ACR-3", cantidad: 2, corte: null, terminado: null },
        { productoId: 3, nombre: "Tornillo", codigo: "TOR", cantidad: 10, corte: null, terminado: null },
      ],
      catalogo,
      densidades,
    );
    // 4 × (0.5 cm × 50 × 40 × 1.19 g) = 4.76 kg
    expect(r.detalle.map((d) => d.kg)).toEqual([4.76, 21.25]);
    expect(r.sinMedidas).toEqual([{ productoId: 3, nombre: "Tornillo", cantidad: 10 }]);
  });

  it("avisa del material sin densidad", () => {
    const r = pesoDeLineas([{ productoId: 1, nombre: "Corte", codigo: null, cantidad: 1, corte: corte("PVC") as never, terminado: null }], catalogo, densidades);
    expect(r.detalle).toEqual([]);
    expect(r.sinMedidas[0].faltaDensidad).toBe("PVC");
  });
});

describe("campos del transporte", () => {
  it("separa el RUC y la razón social del transportista del many2one", () => {
    const c = camposDeGuia({
      ...META,
      x_transportista_id: { type: "many2one", string: "Transportista", relation: "res.partner" },
      x_ruc_transportista: { type: "char", string: "RUC transportista" },
      x_razon: { type: "char", string: "Razón social transportista" },
      x_conductor_id: { type: "many2one", string: "Conductor", relation: "res.partner" },
      x_dni_conductor: { type: "char", string: "DNI conductor" },
      x_licencia: { type: "char", string: "Licencia de conducir" },
      x_placa: { type: "char", string: "Placa" },
    });
    expect(c).toMatchObject({
      transportista: "x_transportista_id",
      transportistaRuc: "x_ruc_transportista",
      transportistaRazon: "x_razon",
      conductor: "x_conductor_id",
      conductorDoc: "x_dni_conductor",
      licencia: "x_licencia",
      placa: "x_placa",
      vehiculoM1: "x_m1",
    });
  });
});
