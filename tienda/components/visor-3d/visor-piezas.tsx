"use client";

/**
 * Visor 3D paramétrico de productos armados por paneles (cajas, ánforas,
 * porta afiches, alzadores...). Recibe la geometría que genera la plantilla
 * (piezas con espesor real, en mm) y la dibuja: no hay modelos ni imágenes
 * precalculadas por combinación.
 *
 * Esta geometría es solo de visualización: no es apta para fabricación.
 */

import { useFrame } from "@react-three/fiber";
import { Edges, Html, Line } from "@react-three/drei";
import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Cota, Geometria, Pieza } from "@/lib/configurador/tipos";
import { ESCALA, Escenario, type Modo, type Vista } from "./escenario";

export interface AparienciaMaterial {
  hex: string;
  acabado: "transparente" | "translucido" | "opaco" | "espejo";
}

export interface OpcionesVisor {
  vista: Vista;
  modo: Modo;
  cotas: boolean;
  despiece: boolean;
  accesorios: boolean;
  reinicio: number;
}

function oscurecer(hex: string, f: number) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s * 1.1), Math.max(0, Math.min(1, hsl.l * f)));
  return `#${c.getHexString()}`;
}

function Material({ hex, acabado, tecnico, resaltado }: { hex: string; acabado: Pieza["acabado"] | AparienciaMaterial["acabado"]; tecnico: boolean; resaltado: boolean }) {
  if (tecnico)
    return <meshBasicMaterial color={resaltado ? "#e6e9ff" : "#ffffff"} transparent opacity={0.92} polygonOffset polygonOffsetFactor={1} />;
  switch (acabado) {
    case "transparente":
      return (
        <meshPhysicalMaterial
          color={hex}
          transparent
          opacity={resaltado ? 0.38 : 0.16}
          roughness={0.04}
          metalness={0}
          clearcoat={1}
          clearcoatRoughness={0.05}
          reflectivity={0.6}
          envMapIntensity={1.4}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      );
    case "translucido":
      return <meshPhysicalMaterial color={hex} transparent opacity={0.82} roughness={0.32} clearcoat={0.8} depthWrite={false} side={THREE.DoubleSide} emissive={resaltado ? "#1f15c4" : "#000000"} emissiveIntensity={resaltado ? 0.15 : 0} />;
    case "espejo":
      return <meshStandardMaterial color={hex} metalness={1} roughness={0.06} envMapIntensity={1.6} emissive={resaltado ? "#1f15c4" : "#000000"} emissiveIntensity={resaltado ? 0.15 : 0} />;
    case "metal":
      return <meshStandardMaterial color={hex} metalness={0.9} roughness={0.28} />;
    default:
      return <meshPhysicalMaterial color={hex} roughness={0.18} clearcoat={1} clearcoatRoughness={0.08} emissive={resaltado ? "#1f15c4" : "#000000"} emissiveIntensity={resaltado ? 0.15 : 0} />;
  }
}

function Panel({
  pieza,
  material,
  despiece,
  separacion,
  tecnico,
  resaltado,
  alResaltar,
}: {
  pieza: Pieza;
  material: AparienciaMaterial;
  despiece: boolean;
  separacion: number;
  tecnico: boolean;
  resaltado: boolean;
  alResaltar: (id: string | null) => void;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const destino = useMemo(() => {
    const e = despiece && pieza.explosion ? pieza.explosion : [0, 0, 0];
    return new THREE.Vector3(
      (pieza.posicion[0] + e[0] * separacion) * ESCALA,
      (pieza.posicion[1] + e[1] * separacion) * ESCALA,
      (pieza.posicion[2] + e[2] * separacion) * ESCALA,
    );
  }, [pieza.posicion, pieza.explosion, despiece, separacion]);

  useFrame((_, dt) => {
    if (!ref.current) return;
    ref.current.position.lerp(destino, 1 - Math.exp(-dt * 10));
  });

  const hex = pieza.color ?? material.hex;
  const acabado = pieza.acabado ?? material.acabado;
  const borde = tecnico
    ? resaltado
      ? "#1f15c4"
      : "#1d2233"
    : resaltado
      ? "#1f15c4"
      : acabado === "transparente"
        ? oscurecer(hex, 0.5)
        : acabado === "opaco" && new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }).l < 0.25
          ? "#4a4f5a"
          : oscurecer(hex, 0.8);

  return (
    <mesh
      ref={ref}
      position={destino.toArray()}
      renderOrder={acabado === "transparente" ? 2 : 1}
      onPointerOver={(e) => {
        e.stopPropagation();
        alResaltar(pieza.id);
      }}
      onPointerOut={() => alResaltar(null)}
    >
      <boxGeometry args={[pieza.dims[0] * ESCALA, pieza.dims[1] * ESCALA, pieza.dims[2] * ESCALA]} />
      <Material hex={hex} acabado={acabado} tecnico={tecnico} resaltado={resaltado} />
      <Edges threshold={20} color={borde} lineWidth={resaltado ? 2 : tecnico ? 1.2 : 1} />
      {resaltado && (
        <Html center distanceFactor={undefined} position={[0, (pieza.dims[1] * ESCALA) / 2 + 0.12, 0]} style={{ pointerEvents: "none" }}>
          <div className="rounded-md bg-ink/90 px-2 py-1 text-[11px] whitespace-nowrap text-white shadow-lg">
            <b className="font-semibold">{pieza.nombre}</b>{" "}
            <span className="text-white/70">
              {[...pieza.dims].sort((a, b) => b - a).slice(0, 2).map((d) => Math.round(d)).join(" × ")} mm
            </span>
          </div>
        </Html>
      )}
    </mesh>
  );
}

/** Etiqueta de cota como sprite (textura de canvas): siempre mira a la cámara. */
function EtiquetaCota({ texto, posicion, alto }: { texto: string; posicion: THREE.Vector3; alto: number }) {
  const { textura, aspecto } = useMemo(() => {
    const c = document.createElement("canvas");
    const fs = 64;
    const g = c.getContext("2d")!;
    g.font = `600 ${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const w = Math.ceil(g.measureText(texto).width) + fs;
    c.width = w;
    c.height = Math.round(fs * 1.6);
    const g2 = c.getContext("2d")!;
    g2.fillStyle = "#1f15c4";
    const r = c.height / 3;
    g2.beginPath();
    g2.roundRect(0, 0, c.width, c.height, r);
    g2.fill();
    g2.font = `600 ${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    g2.fillStyle = "#ffffff";
    g2.textAlign = "center";
    g2.textBaseline = "middle";
    g2.fillText(texto, c.width / 2, c.height / 2 + 2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return { textura: t, aspecto: c.width / c.height };
  }, [texto]);
  return (
    <sprite position={posicion} scale={[alto * aspecto, alto, 1]} renderOrder={10}>
      <spriteMaterial map={textura} depthTest={false} transparent />
    </sprite>
  );
}

function LineaCota({ cota, alto }: { cota: Cota; alto: number }) {
  const s = (p: [number, number, number]) => new THREE.Vector3(p[0] * ESCALA, p[1] * ESCALA, p[2] * ESCALA);
  const a = s(cota.desde);
  const b = s(cota.hasta);
  const d = s(cota.desplazamiento);
  const a2 = a.clone().add(d);
  const b2 = b.clone().add(d);
  const dirLinea = b2.clone().sub(a2).normalize();
  const tick = d.clone().normalize().multiplyScalar(alto * 0.5);
  const flecha = dirLinea.clone().multiplyScalar(alto * 0.6);
  const perp = d.clone().normalize().multiplyScalar(alto * 0.3);
  const color = "#1f15c4";
  const mitad = a2.clone().add(b2).multiplyScalar(0.5);
  return (
    <group>
      <Line points={[a, a2.clone().add(tick)]} color={color} lineWidth={0.8} transparent opacity={0.5} />
      <Line points={[b, b2.clone().add(tick)]} color={color} lineWidth={0.8} transparent opacity={0.5} />
      <Line points={[a2, b2]} color={color} lineWidth={1.4} />
      <Line points={[a2.clone().add(flecha).add(perp), a2, a2.clone().add(flecha).sub(perp)]} color={color} lineWidth={1.4} />
      <Line points={[b2.clone().sub(flecha).add(perp), b2, b2.clone().sub(flecha).sub(perp)]} color={color} lineWidth={1.4} />
      <EtiquetaCota texto={cota.etiqueta} posicion={mitad} alto={alto} />
    </group>
  );
}

function Grabado({ texto, centro, ancho, oscuro }: { texto: string; centro: [number, number, number]; ancho: number; oscuro: boolean }) {
  const textura = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 256;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, c.width, c.height);
    let fs = 150;
    g.font = `600 ${fs}px ui-sans-serif, system-ui, sans-serif`;
    while (g.measureText(texto).width > c.width * 0.92 && fs > 20) {
      fs -= 6;
      g.font = `600 ${fs}px ui-sans-serif, system-ui, sans-serif`;
    }
    g.fillStyle = oscuro ? "rgba(255,255,255,0.88)" : "rgba(240,244,248,0.95)";
    g.strokeStyle = oscuro ? "rgba(255,255,255,0.3)" : "rgba(60,70,90,0.35)";
    g.lineWidth = 3;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.strokeText(texto, c.width / 2, c.height / 2);
    g.fillText(texto, c.width / 2, c.height / 2);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [texto, oscuro]);
  const w = ancho * ESCALA;
  return (
    <mesh position={[centro[0] * ESCALA, centro[1] * ESCALA, centro[2] * ESCALA]} renderOrder={5}>
      <planeGeometry args={[w, w / 4]} />
      <meshBasicMaterial map={textura} transparent depthWrite={false} />
    </mesh>
  );
}

export function medidasEscena(geo: Geometria) {
  const caja = new THREE.Box3();
  for (const p of geo.piezas) {
    const c = new THREE.Vector3(...p.posicion);
    const h = new THREE.Vector3(...p.dims).multiplyScalar(0.5);
    caja.expandByPoint(c.clone().sub(h));
    caja.expandByPoint(c.clone().add(h));
  }
  if (caja.isEmpty()) return { offset: [0, 0, 0] as [number, number, number], radio: 1, centroY: 0.5, mayor: 100 };
  const tam = caja.getSize(new THREE.Vector3());
  const centro = caja.getCenter(new THREE.Vector3());
  return {
    offset: [-centro.x, -caja.min.y, -centro.z] as [number, number, number],
    radio: (tam.length() / 2) * ESCALA,
    centroY: (tam.y / 2) * ESCALA,
    mayor: Math.max(tam.x, tam.y, tam.z),
  };
}

export function VisorPiezas({
  geometria,
  material,
  opciones,
  autoRotar,
  className,
}: {
  geometria: Geometria;
  material: AparienciaMaterial;
  opciones: OpcionesVisor;
  autoRotar?: boolean;
  className?: string;
}) {
  const [resaltado, setResaltado] = useState<string | null>(null);
  const m = medidasEscena(geometria);
  const off = m.offset;
  const tecnico = opciones.modo === "tecnico";
  const piezas = opciones.accesorios ? geometria.piezas : geometria.piezas.filter((p) => p.rol !== "accesorio");
  const separacion = m.mayor * 0.28;
  const oscuro = material.acabado === "opaco" && new THREE.Color(material.hex).getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;

  return (
    <Escenario
      radio={m.radio}
      centroY={m.centroY}
      vista={opciones.vista}
      modo={opciones.modo}
      reinicio={opciones.reinicio}
      autoRotar={autoRotar}
      className={className}
    >
      <group position={[off[0] * ESCALA, off[1] * ESCALA, off[2] * ESCALA]}>
        {piezas.map((p) => (
          <Panel
            key={p.id}
            pieza={p}
            material={material}
            despiece={opciones.despiece}
            separacion={separacion}
            tecnico={tecnico}
            resaltado={resaltado === p.id}
            alResaltar={setResaltado}
          />
        ))}
        {geometria.grabado && !opciones.despiece && (
          <Grabado texto={geometria.grabado.texto} centro={geometria.grabado.centro} ancho={geometria.grabado.ancho} oscuro={oscuro} />
        )}
        {opciones.cotas && !opciones.despiece && geometria.cotas.map((c, i) => <LineaCota key={i} cota={c} alto={m.radio * 0.075} />)}
      </group>
    </Escenario>
  );
}
