/** Iconos de las figuras de corte láser. */
export function FiguraIcono({ figura, className }: { figura: string; className?: string }) {
  const comun = { fill: "var(--primary-soft)", stroke: "var(--primary)", strokeWidth: 2.5, strokeLinejoin: "round" as const };
  let forma;
  switch (figura) {
    case "cuadrado":
      forma = <rect x={9} y={9} width={30} height={30} rx={2} {...comun} />;
      break;
    case "circulo":
      forma = <circle cx={24} cy={24} r={16} {...comun} />;
      break;
    case "ovalo":
      forma = <ellipse cx={24} cy={24} rx={19} ry={12} {...comun} />;
      break;
    case "triangulo":
      forma = <path d="M24 8 L41 38 H7 Z" {...comun} />;
      break;
    case "poligono":
      forma = <path d="M24 7 L39 15.5 V32.5 L24 41 L9 32.5 V15.5 Z" {...comun} />;
      break;
    case "anillo":
      forma = <path d="M24 7a17 17 0 1 0 0.01 0Z M24 15a9 9 0 1 1 -0.01 0Z" fillRule="evenodd" {...comun} />;
      break;
    default:
      forma = <rect x={5} y={12} width={38} height={24} rx={4} {...comun} />;
  }
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      {forma}
    </svg>
  );
}
