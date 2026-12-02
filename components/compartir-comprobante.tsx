"use client";

/**
 * El PDF del comprobante de un pedido (el que arma Odoo): verlo, descargarlo y
 * mandárselo al cliente como adjunto.
 *
 * Un enlace de WhatsApp o de Gmail solo lleva texto, así que el adjunto viaja
 * por la hoja de compartir del sistema (`navigator.share` con archivos): en el
 * celular, y en Chrome, Edge y Safari de escritorio, ahí salen WhatsApp, Gmail,
 * Outlook… con el PDF ya adjunto. Donde no se puede, se descarga el PDF y se
 * abre WhatsApp o Gmail con el mensaje escrito para adjuntarlo a mano.
 *
 * El PDF se pide al abrir el menú: Safari solo deja compartir si se llama en el
 * mismo toque, sin esperar a la red.
 */

import { useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, FileDown, FileText, Loader2, Mail, MessageCircle, Paperclip, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { enlaceGmail, enlaceWhatsApp } from "@/lib/compartir";
import { mensajeComprobante, tituloComprobante } from "@/lib/odoo/facturas-texto";

interface Props {
  codigo: string;
  /** El número del comprobante en Odoo ("BOL B001-00000045"). */
  nombre: string;
  telefono?: string | null;
}

const sinSuscripcion = () => () => {};

/** Si el navegador comparte archivos (no solo texto). */
const usePuedeCompartirArchivos = () =>
  useSyncExternalStore(
    sinSuscripcion,
    () => {
      if (typeof navigator === "undefined" || typeof navigator.canShare !== "function") return false;
      try {
        return navigator.canShare({ files: [new File([""], "x.pdf", { type: "application/pdf" })] });
      } catch {
        return false;
      }
    },
    () => false,
  );

export function CompartirComprobante({ codigo, nombre, telefono }: Props) {
  const puedeCompartir = usePuedeCompartirArchivos();
  const [cargando, setCargando] = useState(false);
  const archivo = useRef<Promise<File> | null>(null);

  const ruta = `/pedidos/${encodeURIComponent(codigo)}/comprobante`;
  const titulo = tituloComprobante(nombre);
  const mensaje = mensajeComprobante(nombre, codigo);

  /** El PDF como archivo. Se pide una vez; si falla, se vuelve a pedir la próxima. */
  const pedirArchivo = () => {
    if (!archivo.current) {
      setCargando(true);
      archivo.current = fetch(ruta, { cache: "no-store" })
        .then(async (r) => {
          if (!r.ok) throw new Error((await r.text()) || "No se pudo traer el PDF de Odoo.");
          const nombreArchivo =
            r.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? `${titulo}.pdf`;
          return new File([await r.blob()], nombreArchivo, { type: "application/pdf" });
        })
        .catch((e) => {
          archivo.current = null;
          throw e;
        })
        .finally(() => setCargando(false));
      // Sin esto, un fallo al precargar saldría como "unhandled rejection".
      archivo.current.catch(() => {});
    }
    return archivo.current;
  };

  const descargar = (f: File) => {
    const enlace = document.createElement("a");
    enlace.href = URL.createObjectURL(f);
    enlace.download = f.name;
    enlace.click();
    // Liberarlo en el mismo tick corta descargas en Safari.
    setTimeout(() => URL.revokeObjectURL(enlace.href), 10_000);
  };

  const error = (e: unknown) => toast.error("No se pudo traer el PDF", { description: e instanceof Error ? e.message : undefined });

  const compartir = async () => {
    let f: File;
    try {
      f = await pedirArchivo();
    } catch (e) {
      return error(e);
    }
    try {
      await navigator.share({ files: [f], title: titulo, text: mensaje });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      // El PDF tardó y el navegador ya no lo cuenta como el mismo toque: el segundo es inmediato.
      if (e instanceof DOMException && e.name === "NotAllowedError") {
        toast.info("El PDF ya está listo", { description: "Toca Enviar otra vez." });
        return;
      }
      toast.error("No se pudo compartir");
    }
  };

  /** Sin hoja de compartir: se baja el PDF y se abre la app con el mensaje, para adjuntarlo a mano. */
  const enviarA = async (destino: "whatsapp" | "gmail") => {
    // La pestaña se abre en el mismo toque o el navegador la bloquea; la dirección se pone después.
    const ventana = window.open("about:blank", "_blank");
    try {
      descargar(await pedirArchivo());
    } catch (e) {
      ventana?.close();
      return error(e);
    }
    const url = destino === "whatsapp" ? enlaceWhatsApp(telefono, mensaje) : enlaceGmail(titulo, mensaje);
    if (ventana) {
      ventana.opener = null;
      ventana.location.href = url;
    } else window.open(url, "_blank", "noopener,noreferrer");
    toast.info("Se descargó el PDF", { description: "Adjúntalo en el mensaje que se abrió." });
  };

  return (
    <DropdownMenu onOpenChange={(abierto) => abierto && void pedirArchivo()}>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="gap-1.5" />}>
        <FileText />
        {titulo}
        {cargando ? <Loader2 className="size-3.5 animate-spin" /> : <ChevronDown className="text-muted-foreground size-3.5" />}
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Enviar al cliente</DropdownMenuLabel>
          {puedeCompartir ? (
            <DropdownMenuItem onClick={compartir} className="gap-2">
              <Send />
              <span className="flex flex-col">
                Enviar PDF…
                <span className="text-muted-foreground text-xs">WhatsApp, correo u otra app</span>
              </span>
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem onClick={() => void enviarA("whatsapp")} className="gap-2">
                <MessageCircle className="text-[#25D366]" />
                WhatsApp
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void enviarA("gmail")} className="gap-2">
                <Mail className="text-[#EA4335]" />
                Gmail
              </DropdownMenuItem>
              <p className="text-muted-foreground flex gap-1.5 px-2 py-1 text-xs">
                <Paperclip className="mt-0.5 size-3 shrink-0" />
                Se descarga el PDF para que lo adjuntes.
              </p>
            </>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Archivo</DropdownMenuLabel>
          <DropdownMenuItem render={<a href={ruta} target="_blank" rel="noreferrer" />} className="gap-2">
            <FileText />
            Ver PDF
          </DropdownMenuItem>
          <DropdownMenuItem render={<a href={`${ruta}?descargar=1`} download />} className="gap-2">
            <FileDown />
            Descargar PDF
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
