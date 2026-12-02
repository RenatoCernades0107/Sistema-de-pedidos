import path from "node:path";
import type { NextConfig } from "next";

/**
 * Tienda online de Plexiacril — mockup (Fase 0).
 *
 * Mientras sea demo, nada se indexa: `X-Robots-Tag` en todas las respuestas,
 * además de `robots.ts` y la metadata del layout.
 */
const CABECERAS = [
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
];

const nextConfig: NextConfig = {
  // La tienda vive en `tienda/` dentro del repo del sistema administrativo: su raíz es
  // esta carpeta, no la del repo (que tiene su propio lockfile y su propio proxy.ts).
  turbopack: { root: path.resolve(".") },
  outputFileTracingRoot: path.resolve("."),
  headers() {
    return Promise.resolve([{ source: "/:path*", headers: CABECERAS }]);
  },
};

export default nextConfig;
