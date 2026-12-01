"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";

export const PaginasPdf = dynamic(() => import("./render-paginas-pdf"), {
  ssr: false,
  loading: () => (
    <div role="status" className="text-muted-foreground flex h-full items-center justify-center gap-2 text-sm">
      <Loader2 aria-hidden className="size-4 animate-spin" /> Abriendo…
    </div>
  ),
});
