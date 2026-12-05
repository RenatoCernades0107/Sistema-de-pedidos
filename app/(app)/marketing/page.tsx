import { exigirMarketing } from "@/lib/sesion";
import { listarContactos } from "@/lib/marketing/contactos-servidor";
import { listarPlantillas } from "@/lib/marketing/plantillas-servidor";
import { listarCampanas } from "@/lib/marketing/campanas-servidor";
import { Marketing } from "@/components/marketing/marketing";

/** Los envíos de una campaña salen después de responder (`after`): les damos margen. */
export const maxDuration = 300;

/**
 * Marketing por WhatsApp: liquidación de policarbonato PC011 / PC015. Contactos
 * (de Odoo y manuales), plantillas aprobadas por Meta y campañas con su avance.
 */
export default async function Page() {
  await exigirMarketing();
  const [contactos, plantillas, campanas] = await Promise.all([listarContactos(), listarPlantillas(), listarCampanas()]);

  return (
    <div className="px-4 py-5 md:px-6 md:py-6">
      <header className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight">Marketing WhatsApp</h1>
        <p className="text-muted-foreground mt-0.5 text-sm">
          Liquidación de policarbonato PC011 y PC015: contactos, plantillas aprobadas por Meta y campañas.
        </p>
      </header>
      <Marketing contactos={contactos} plantillas={plantillas} campanas={campanas} />
    </div>
  );
}
