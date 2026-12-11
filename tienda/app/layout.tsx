import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Toaster } from "sonner";
import { Cabecera } from "@/components/marca/cabecera";
import { BannerDemo } from "@/components/marca/demo";
import { Pie } from "@/components/marca/pie";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Plexiacril · Tienda online (demo)", template: "%s · Plexiacril (demo)" },
  description:
    "Compra planchas de acrílico, productos terminados y diseña productos a medida con corte láser. Mockup de demostración.",
  // Entorno de demostración: no indexar.
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  icons: { icon: "/icono.svg" },
  // Vista previa al compartir el enlace (WhatsApp, redes). En Vercel, Next toma el
  // dominio de producción como base para volver absoluta esta ruta.
  openGraph: {
    type: "website",
    locale: "es_PE",
    siteName: "Plexiacril",
    images: [{ url: "/imagenes/og-plexiacril.jpg", width: 1200, height: 630, alt: "Piezas de acrílico cortadas con láser" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-PE" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="flex min-h-dvh flex-col">
        <a href="#contenido" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:shadow-float">
          Saltar al contenido
        </a>
        <BannerDemo />
        <Cabecera />
        <main id="contenido" className="flex-1">
          {children}
        </main>
        <Pie />
        <Toaster position="bottom-center" richColors closeButton />
      </body>
    </html>
  );
}
