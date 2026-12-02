"use client";

/**
 * Pieza láser extruida a su espesor real (complemento de la vista 2D).
 * Se apoya plana sobre el piso, como saldría de la máquina.
 */

import { Edges } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";
import type { GeometriaPieza } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import { ESCALA, Escenario, type Modo, type Vista } from "./escenario";
import type { AparienciaMaterial } from "./visor-piezas";

export function VisorExtruido({
  geometria,
  espesor,
  material,
  vista,
  modo,
  reinicio,
  className,
}: {
  geometria: GeometriaPieza;
  espesor: number;
  material: AparienciaMaterial;
  vista: Vista;
  modo: Modo;
  reinicio: number;
  className?: string;
}) {
  const geo = useMemo(() => {
    const forma = new THREE.Shape(geometria.contorno.map(([x, y]) => new THREE.Vector2(x * ESCALA, y * ESCALA)));
    for (const a of geometria.agujeros) forma.holes.push(new THREE.Path(a.map(([x, y]) => new THREE.Vector2(x * ESCALA, y * ESCALA))));
    const g = new THREE.ExtrudeGeometry(forma, { depth: espesor * ESCALA, bevelEnabled: false, curveSegments: 4 });
    g.rotateX(-Math.PI / 2);
    return g;
  }, [geometria, espesor]);

  const radio = (Math.hypot(geometria.ancho, geometria.alto) / 2) * ESCALA;
  const tecnico = modo === "tecnico";
  const t = material.acabado;

  return (
    <Escenario radio={radio} centroY={(espesor / 2) * ESCALA} vista={vista} modo={modo} reinicio={reinicio} className={className}>
      <mesh geometry={geo}>
        {tecnico ? (
          <meshBasicMaterial color="#ffffff" polygonOffset polygonOffsetFactor={1} />
        ) : t === "transparente" ? (
          <meshPhysicalMaterial color={material.hex} transparent opacity={0.45} roughness={0.05} clearcoat={1} side={THREE.DoubleSide} depthWrite={false} />
        ) : t === "espejo" ? (
          <meshStandardMaterial color={material.hex} metalness={1} roughness={0.08} />
        ) : (
          <meshPhysicalMaterial color={material.hex} roughness={t === "translucido" ? 0.35 : 0.2} clearcoat={1} transparent={t === "translucido"} opacity={t === "translucido" ? 0.85 : 1} />
        )}
        <Edges threshold={25} color={tecnico ? "#1d2233" : "#e11d48"} />
      </mesh>
    </Escenario>
  );
}
