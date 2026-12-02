export default function Cargando() {
  return (
    <div className="contenedor flex flex-col gap-4 py-10" aria-busy="true" aria-label="Cargando">
      <div className="h-8 w-64 animate-pulse rounded-lg bg-muted" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="aspect-[4/5] animate-pulse rounded-2xl bg-muted" />
        ))}
      </div>
    </div>
  );
}
