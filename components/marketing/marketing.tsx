"use client";

import { useState } from "react";
import type { CampanaMarketing, ContactoMarketing, PlantillaMarketing } from "@/lib/marketing/tipos";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Contactos } from "./contactos";
import { Plantillas } from "./plantillas";
import { Campanas } from "./campanas";
import { Seguimiento } from "./seguimiento";

type Vista = "contactos" | "plantillas" | "campanas" | "seguimiento";

function Contador({ n }: { n: number }) {
  return <span className="text-muted-foreground ml-1.5 text-xs tabular-nums">{n}</span>;
}

export function Marketing({
  contactos,
  plantillas,
  campanas,
}: {
  contactos: ContactoMarketing[];
  plantillas: PlantillaMarketing[];
  campanas: CampanaMarketing[];
}) {
  const [vista, setVista] = useState<Vista>("contactos");

  return (
    <Tabs value={vista} onValueChange={(v) => setVista(v as Vista)}>
      <div className="mb-4 min-w-0 overflow-x-auto">
        <TabsList>
          <TabsTrigger value="contactos">
            Contactos
            <Contador n={contactos.length} />
          </TabsTrigger>
          <TabsTrigger value="plantillas">
            Plantillas
            <Contador n={plantillas.length} />
          </TabsTrigger>
          <TabsTrigger value="campanas">
            Campañas
            <Contador n={campanas.length} />
          </TabsTrigger>
          <TabsTrigger value="seguimiento">Seguimiento</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="contactos">
        <Contactos contactos={contactos} />
      </TabsContent>
      <TabsContent value="plantillas">
        <Plantillas plantillas={plantillas} />
      </TabsContent>
      <TabsContent value="campanas">
        <Campanas campanas={campanas} plantillas={plantillas} />
      </TabsContent>
      <TabsContent value="seguimiento">
        <Seguimiento campanas={campanas} plantillas={plantillas} />
      </TabsContent>
    </Tabs>
  );
}
