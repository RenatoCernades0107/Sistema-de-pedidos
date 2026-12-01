import { exigirProcesos } from "@/lib/sesion";
import { SubnavProcesos } from "@/components/procesos/subnav";

/**
 * La Biblioteca de Procesos y Puestos: el manual de procedimientos (MAPRO) y el de
 * organización y funciones (MOF) de Plexiacril. Todos los roles la leen; se
 * escribe en `lib/biblioteca/` y `contenido/procesos/`.
 */
export default async function ProcesosLayout({ children }: { children: React.ReactNode }) {
  await exigirProcesos();
  return (
    <>
      <SubnavProcesos />
      <div className="px-4 py-5 md:px-6 md:py-6 print:p-0">{children}</div>
    </>
  );
}
