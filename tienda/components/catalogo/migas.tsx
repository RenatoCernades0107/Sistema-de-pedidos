import Link from "next/link";
import { ChevronRight } from "lucide-react";

export function Migas({ items }: { items: { href?: string; etiqueta: string }[] }) {
  return (
    <nav aria-label="Migas de pan" className="contenedor pt-4">
      <ol className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <li>
          <Link href="/" className="hover:text-foreground">
            Inicio
          </Link>
        </li>
        {items.map((i) => (
          <li key={i.etiqueta} className="flex items-center gap-1">
            <ChevronRight className="size-3" aria-hidden />
            {i.href ? (
              <Link href={i.href} className="hover:text-foreground">
                {i.etiqueta}
              </Link>
            ) : (
              <span aria-current="page" className="text-foreground">
                {i.etiqueta}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
