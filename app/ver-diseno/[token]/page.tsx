import { notFound } from "next/navigation";
import { z } from "zod";
import { clienteServidor } from "@/lib/supabase-servidor";
import { VisorCompartido } from "@/components/disenos/visor-compartido";

export const metadata = {
  title: "Vista 3D · Plexiacril",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page({ params }: PageProps<"/ver-diseno/[token]">) {
  const { token } = await params;
  if (!z.uuid().safeParse(token).success) notFound();
  const supabase = await clienteServidor();
  const { data } = await supabase.rpc("modelo_diseno_publico", { p_token: token }).maybeSingle();
  if (!data) notFound();

  return (
    <main className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-5 px-4 py-6 sm:px-8 sm:py-9">
      <header>
        <p className="text-primary mb-1 text-sm font-semibold">Plexiacril · Vista 3D</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{data.nombre}</h1>
        <p className="text-muted-foreground mt-1 text-sm">Arrastra para girar y pellizca o usa la rueda para acercar.</p>
      </header>
      <VisorCompartido modelo={data.modelo} />
    </main>
  );
}
