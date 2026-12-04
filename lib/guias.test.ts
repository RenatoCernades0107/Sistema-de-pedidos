import { describe, expect, it } from "vitest";
import {
  botonesDeArch,
  botonesDeGuia,
  camposDeGuia,
  camposDeReferencia,
  estadoSunatDe,
  notaDeGuia,
  opcionDeSeleccion,
  pesoBruto,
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

  it("suma el peso por cantidad", () => {
    expect(pesoBruto([{ cantidad: 2, pesoUnitario: 12.5 }, { cantidad: 1, pesoUnitario: 1.004 }, { cantidad: 3, pesoUnitario: 0 }])).toBe(26);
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
