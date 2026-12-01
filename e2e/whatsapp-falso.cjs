const { randomUUID } = require("node:crypto");

const fetchReal = globalThis.fetch;
globalThis.fetch = async (recurso, opciones) => {
  const url = new URL(recurso instanceof Request ? recurso.url : recurso);
  if (!["api.kapso.ai", "graph.facebook.com"].includes(url.hostname)) return fetchReal(recurso, opciones);
  if (url.hostname !== "api.kapso.ai" || !url.pathname.startsWith("/meta/whatsapp/")) {
    throw new Error("Ruta de WhatsApp ajena a las pruebas");
  }
  if (url.pathname.endsWith("/media")) {
    if (!(opciones?.body instanceof FormData)) throw new Error("La subida debe usar FormData");
    const archivo = opciones.body.get("file");
    const mime = opciones.body.get("type");
    if (!(archivo instanceof File) || !archivo.size || archivo.type !== mime) throw new Error("Archivo de prueba inválido");
    if (mime === "image/png") return Response.json({ id: "fotoE2E" });
    if (mime === "application/pdf") return Response.json({ id: "pdfE2E" });
  }
  if (url.pathname.endsWith("/messages")) {
    const mensaje = JSON.parse(opciones.body);
    if (mensaje.to !== "51900000001") throw new Error("Número de WhatsApp ajeno a las pruebas");
    if (mensaje.type === "image" && mensaje.image?.id === "fotoE2E" ||
        mensaje.type === "document" && mensaje.document?.id === "pdfE2E" && mensaje.document?.filename === "plano-e2e.pdf") {
      return Response.json({ messaging_product: "whatsapp", messages: [{ id: `wamid.e2e.${randomUUID()}` }] });
    }
  }
  throw new Error("Mensaje de WhatsApp ajeno a las pruebas");
};
