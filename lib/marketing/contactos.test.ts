import { describe, expect, it } from "vitest";
import { csvDeCorreos, FILTROS_INICIALES, filtrarContactos, filtrosActivos, normalizarCorreo } from "./contactos";
import type { ContactoMarketing } from "./tipos";

const base: ContactoMarketing = {
  id: "x",
  nombre: "X",
  empresa: null,
  telefono: null,
  origen: "odoo",
  tipo: "cliente_pc",
  odooPartnerId: null,
  ultimaCompraPc: null,
  unidadesPc: null,
  notas: null,
  noContactar: false,
  creadoEn: "2026-01-01",
  ruc: null,
  email: null,
  sitioWeb: null,
  ciudad: null,
  facebook: null,
  instagram: null,
  tiktok: null,
  segmento: null,
  clasificacionEstado: "sin_analizar",
  clasificacionResumen: null,
  clasificacionConfianza: null,
  clasificacionFuentes: [],
  clasificacionError: null,
  clasificadoEn: null,
};
const c = (p: Partial<ContactoMarketing>): ContactoMarketing => ({
  ...base,
  ...p,
});

const empresa = c({
  id: "e",
  nombre: "Letreros SAC",
  ruc: "20123456789",
  telefono: "51987654321",
  email: "ventas@letreros.pe",
});
const conNegocio = c({
  id: "n",
  nombre: "Juan Pérez",
  ruc: "10456789012",
  telefono: "51911111111",
});
const persona = c({
  id: "p",
  nombre: "Ana Ríos",
  email: "ana@gmail.com",
  noContactar: true,
});
const todos = [empresa, conNegocio, persona];
const ids = (f: Partial<typeof FILTROS_INICIALES>) =>
  filtrarContactos(todos, { ...FILTROS_INICIALES, ...f }).map((x) => x.id);

describe("filtrarContactos", () => {
  it("sin filtros devuelve todos", () => {
    expect(ids({})).toEqual(["e", "n", "p"]);
  });

  it("por teléfono y correo", () => {
    expect(ids({ canal: "con_telefono" })).toEqual(["e", "n"]);
    expect(ids({ canal: "sin_telefono" })).toEqual(["p"]);
    expect(ids({ canal: "con_correo" })).toEqual(["e", "p"]);
    expect(ids({ canal: "sin_correo" })).toEqual(["n"]);
    expect(ids({ canal: "telefono_y_correo" })).toEqual(["e"]);
  });

  it("negocios, empresas y personas", () => {
    expect(ids({ personeria: "negocios" })).toEqual(["e", "n"]);
    expect(ids({ personeria: "empresas" })).toEqual(["e"]);
    expect(ids({ personeria: "personas" })).toEqual(["p"]);
  });

  it("oculta a quien no quiere ser contactado", () => {
    expect(ids({ soloContactables: true })).toEqual(["e", "n"]);
  });

  it("busca por correo, RUC y nombre sin tildes", () => {
    expect(ids({ busqueda: "letreros.pe" })).toEqual(["e"]);
    expect(ids({ busqueda: "10456" })).toEqual(["n"]);
    expect(ids({ busqueda: "perez" })).toEqual(["n"]);
  });

  it("cuenta los filtros activos", () => {
    expect(filtrosActivos(FILTROS_INICIALES)).toBe(0);
    expect(
      filtrosActivos({
        ...FILTROS_INICIALES,
        canal: "con_correo",
        soloContactables: true,
        busqueda: "x",
      }),
    ).toBe(2);
  });
});

describe("normalizarCorreo", () => {
  it("toma el primer correo válido, en minúsculas", () => {
    expect(normalizarCorreo(" Ventas@Acme.PE ")).toBe("ventas@acme.pe");
    expect(normalizarCorreo("malo; compras@acme.pe, otro@acme.pe")).toBe("compras@acme.pe");
    expect(normalizarCorreo("<info@acme.com.pe>")).toBe("info@acme.com.pe");
  });

  it("descarta lo que no es correo", () => {
    expect(normalizarCorreo(null)).toBeNull();
    expect(normalizarCorreo("")).toBeNull();
    expect(normalizarCorreo("sin correo")).toBeNull();
    expect(normalizarCorreo("a@b")).toBeNull();
  });
});

describe("csvDeCorreos", () => {
  it("solo contactables con correo, sin repetir, y escapa celdas", () => {
    const csv = csvDeCorreos(
      [
        empresa,
        c({ id: "d", nombre: "Duplicado", email: "ventas@letreros.pe" }),
        persona,
        c({
          id: "f",
          nombre: "=HYPERLINK(1)",
          empresa: 'Acme, "SAC"',
          email: "x@acme.pe",
          segmento: "revendedor",
          clasificacionEstado: "confirmado",
        }),
      ],
      (s) => s.toUpperCase(),
    );
    expect(csv.trim().split("\r\n")).toEqual([
      "correo,nombre,empresa,ruc,telefono,segmento,ciudad",
      "ventas@letreros.pe,Letreros SAC,,20123456789,51987654321,,",
      `x@acme.pe,'=HYPERLINK(1),"Acme, ""SAC""",,,REVENDEDOR,`,
    ]);
  });
});
