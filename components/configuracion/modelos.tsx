"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { guardarConfigModelos } from "@/app/(app)/configuracion/acciones";
import type { ConfigModelos, ModelosAsistente } from "@/lib/llm/modelos-config";
import { Button } from "@/components/ui/button";
import { Campo } from "@/components/ui/campo";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface Borrador {
  modelo: string;
  respaldo: string;
}

const aBorrador = (m: ModelosAsistente): Borrador => ({ modelo: m.modelo, respaldo: m.respaldo.join("\n") });
const aModelos = (b: Borrador): ModelosAsistente => ({
  modelo: b.modelo.trim(),
  respaldo: b.respaldo
    .split(/[\n,]/)
    .map((m) => m.trim())
    .filter(Boolean),
});

function Asistente({
  titulo,
  descripcion,
  ejemplo,
  valor,
  alCambiar,
}: {
  titulo: string;
  descripcion: string;
  ejemplo: string;
  valor: Borrador;
  alCambiar: (b: Borrador) => void;
}) {
  return (
    <section className="bg-card rounded-xl border">
      <header className="bg-muted/40 border-b px-4 py-3">
        <h2 className="text-sm font-medium">{titulo}</h2>
        <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">{descripcion}</p>
      </header>
      <div className="flex flex-col gap-4 p-4">
        <Campo label="Modelo principal" ayuda="Déjalo vacío para usar los modelos que trae el servidor.">
          <Input
            value={valor.modelo}
            placeholder={ejemplo}
            onChange={(e) => alCambiar({ ...valor, modelo: e.target.value })}
            className="font-mono text-sm"
            autoCapitalize="off"
            spellCheck={false}
          />
        </Campo>
        <Campo
          label="Modelos de respaldo, en orden"
          ayuda="Uno por línea. Si el principal está saturado, se prueba el primero; si ese también, el siguiente."
        >
          <Textarea
            value={valor.respaldo}
            rows={3}
            disabled={!valor.modelo.trim()}
            onChange={(e) => alCambiar({ ...valor, respaldo: e.target.value })}
            className="font-mono text-sm"
            spellCheck={false}
          />
        </Campo>
      </div>
    </section>
  );
}

/**
 * Qué modelos de IA usa cada asistente y en qué orden pasa de uno a otro si el
 * primero está saturado. Los cambios valen desde la siguiente respuesta.
 */
export function FormModelos({ config }: { config: ConfigModelos }) {
  const router = useRouter();
  const [diseno, setDiseno] = useState(aBorrador(config.diseno));
  const [whatsapp, setWhatsapp] = useState(aBorrador(config.whatsapp));
  const [rapido, setRapido] = useState(aBorrador(config.rapido));
  const [guardando, iniciar] = useTransition();

  const nuevo: ConfigModelos = { diseno: aModelos(diseno), whatsapp: aModelos(whatsapp), rapido: aModelos(rapido) };
  const sucio = JSON.stringify(nuevo) !== JSON.stringify(config);

  const guardar = () =>
    iniciar(async () => {
      const r = await guardarConfigModelos(nuevo);
      if (!r.ok) {
        toast.error("No se guardó", { description: r.error });
        return;
      }
      toast.success("Modelos guardados");
      router.refresh();
    });

  return (
    <form
      className="flex max-w-xl flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (sucio) guardar();
      }}
    >
      <Asistente
        titulo="Asistente de diseños"
        descripcion="El chat de /disenos que dibuja y cotiza piezas."
        ejemplo="ag/claude-opus-4-6-thinking"
        valor={diseno}
        alCambiar={setDiseno}
      />
      <Asistente
        titulo="Modelo rápido (subagentes)"
        descripcion="Trabaja en paralelo con el asistente de diseños: busca la plancha mientras se diseña y pone el título. Conviene uno barato y veloz. Vacío: el del servidor o, sin él, el de diseños sin razonamiento."
        ejemplo="ag/claude-haiku-5-5"
        valor={rapido}
        alCambiar={setRapido}
      />
      <Asistente
        titulo="Agente de WhatsApp"
        descripcion="Responde a los clientes y también lee los archivos del conocimiento. Los embeddings no se cambian aquí."
        ejemplo="ag/gemini-3.8-flash-high"
        valor={whatsapp}
        alCambiar={setWhatsapp}
      />
      <div className="flex justify-end">
        <Button type="submit" disabled={guardando || !sucio}>
          {guardando ? "Guardando…" : "Guardar"}
        </Button>
      </div>
    </form>
  );
}
