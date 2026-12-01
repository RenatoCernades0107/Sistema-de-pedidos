import { describe, expect, it, vi } from "vitest";
import { anuncioDeReferral, enviarArchivoWhatsApp, envioDe } from "./canal";
import { datosArchivoWhatsApp } from "./adjuntos-asesor";
import { leerAnuncio } from "./pruebas";

describe("anuncioDeReferral", () => {
  it("lee el referral de Meta (Click-to-WhatsApp)", () => {
    expect(
      anuncioDeReferral({
        source_type: "ad",
        source_id: "120210",
        source_url: "https://fb.me/x",
        headline: "Acrílico a precio de fábrica",
        body: "Escríbenos",
        ctwa_clid: "abc",
      }),
    ).toEqual({ sourceId: "120210", titulo: "Acrílico a precio de fábrica", texto: "Escríbenos", url: "https://fb.me/x", ctwaClid: "abc" });
  });

  it("sin datos del anuncio no hay anuncio", () => {
    expect(anuncioDeReferral(undefined)).toBeNull();
    expect(anuncioDeReferral({ source_type: "ad" })).toBeNull();
  });

  it("lo guardado en una prueba se lee igual", () => {
    expect(leerAnuncio({ sourceId: "1", titulo: " T ", basura: 3 })).toEqual({ sourceId: "1", titulo: "T" });
    expect(leerAnuncio({})).toBeNull();
  });
});

describe("envioDe", () => {
  const enlaces = new Map([["d1", "https://firmada/foto.jpg"], ["d2", "https://firmada/cat.pdf"]]);

  it("texto, foto con pie y PDF con nombre", () => {
    expect(envioDe({ tipo: "texto", texto: "Hola" }, enlaces)).toEqual({ tipo: "texto", body: "Hola" });
    expect(
      envioDe({ tipo: "archivo", adjunto: { documentoId: "d1", nombre: "foto.jpg", mime: "image/jpeg", tipo: "foto" }, texto: "Así queda" }, enlaces),
    ).toEqual({ tipo: "imagen", link: "https://firmada/foto.jpg", caption: "Así queda" });
    expect(
      envioDe({ tipo: "archivo", adjunto: { documentoId: "d2", nombre: "Catálogo.pdf", mime: "application/pdf", tipo: "catalogo" } }, enlaces),
    ).toMatchObject({ tipo: "documento", filename: "Catálogo.pdf" });
  });

  it("sin enlace no se envía", () => {
    expect(
      envioDe({ tipo: "archivo", adjunto: { documentoId: "zz", nombre: "x", mime: "image/png", tipo: "foto" } }, enlaces),
    ).toBeNull();
  });
});

describe("archivos del asesor", () => {
  it("sube una foto y un PDF con su MIME y envía cada uno por su ID", async () => {
    const media = { upload: vi.fn().mockResolvedValueOnce({ id: "imagen1" }).mockResolvedValueOnce({ id: "documento2" }) };
    const messages = { sendImage: vi.fn(), sendDocument: vi.fn() };
    const destino = { phoneNumberId: "1000", to: "51988887777" };
    const foto = new Blob(["foto"], { type: "image/png" });
    const pdf = new Blob(["pdf"], { type: "application/pdf" });
    await enviarArchivoWhatsApp({ media, messages }, destino, { nombre: "foto.png", mime: "image/png" }, foto);
    await enviarArchivoWhatsApp({ media, messages }, destino, { nombre: "presupuesto.pdf", mime: "application/pdf" }, pdf);
    expect(media.upload.mock.calls).toEqual([
      [{ phoneNumberId: "1000", type: "image/png", file: foto, fileName: "foto.png" }],
      [{ phoneNumberId: "1000", type: "application/pdf", file: pdf, fileName: "presupuesto.pdf" }],
    ]);
    expect(messages.sendImage).toHaveBeenCalledWith({ ...destino, image: { id: "imagen1" } });
    expect(messages.sendDocument).toHaveBeenCalledWith({ ...destino, document: { id: "documento2", filename: "presupuesto.pdf" } });
  });

  it("aplica los límites y reconoce archivos sin MIME", () => {
    expect(datosArchivoWhatsApp({ name: "plano.PDF", type: "", size: 12 })).toMatchObject({ ok: true, mime: "application/pdf" });
    expect(datosArchivoWhatsApp({ name: "foto.jpeg", type: "", size: 5 * 1024 * 1024 + 1 })).toMatchObject({ ok: false });
    expect(datosArchivoWhatsApp({ name: "formulario.html", type: "text/html", size: 12 })).toMatchObject({ ok: false });
    expect(datosArchivoWhatsApp({ name: "cotizacion.xlsx", type: "application/octet-stream", size: 12 }))
      .toMatchObject({ ok: true, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  });
});
