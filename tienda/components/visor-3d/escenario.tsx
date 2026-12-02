"use client";

/**
 * Escenario 3D común: lienzo, luces (sin descargar mapas HDR), piso con
 * retícula, controles de órbita y cámaras (perspectiva o técnica ortográfica).
 * Lo usan el visor de productos por paneles y el de piezas láser extruidas.
 *
 * Unidades de escena: 1 unidad = 100 mm.
 */

import { Canvas, useThree } from "@react-three/fiber";
import {
  ContactShadows,
  Environment,
  Grid,
  Lightformer,
  OrbitControls,
  OrthographicCamera,
  PerspectiveCamera,
} from "@react-three/drei";
import { useEffect, useRef, type ReactNode } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

export const ESCALA = 1 / 100;

export type Vista = "iso" | "frente" | "lateral" | "superior";
export type Modo = "realista" | "tecnico";

const DIRECCIONES: Record<Vista, [number, number, number]> = {
  iso: [1, 0.72, 1.35],
  frente: [0, 0.08, 1],
  lateral: [1, 0.08, 0],
  superior: [0, 1, 0.001],
};

/** Coloca la cámara según la vista y el tamaño del modelo. */
function ControlCamara({
  vista,
  radio,
  centroY,
  reinicio,
  modo,
}: {
  vista: Vista;
  radio: number;
  centroY: number;
  reinicio: number;
  modo: Modo;
}) {
  const get = useThree((s) => s.get);
  const camaraActual = useThree((s) => s.camera);
  const controlesActuales = useThree((s) => s.controls);
  const size = useThree((s) => s.size);
  // Reencuadra si el modelo cambia mucho de tamaño (no en cada milímetro).
  const escalon = Math.round(Math.log2(Math.max(radio, 0.01)) * 2);

  useEffect(() => {
    // Las cámaras de three.js son objetos mutables por diseño: se leen del estado de R3F.
    const { camera, controls: c } = get();
    const controls = c as unknown as OrbitControlsImpl | null;
    const dir = new THREE.Vector3(...DIRECCIONES[vista]).normalize();
    const target = new THREE.Vector3(0, centroY, 0);
    if (camera instanceof THREE.OrthographicCamera) {
      camera.position.copy(target).addScaledVector(dir, radio * 6);
      camera.zoom = Math.min(size.width, size.height) / (radio * 2.6);
      camera.near = 0.01;
      camera.far = radio * 20;
    } else {
      const persp = camera as THREE.PerspectiveCamera;
      const ajuste = size.width < size.height ? 1.25 : 1;
      const d = (radio / Math.sin(THREE.MathUtils.degToRad(persp.fov / 2))) * 1.08 * ajuste;
      camera.position.copy(target).addScaledVector(dir, d);
      camera.near = Math.max(0.01, d / 100);
      camera.far = d * 20;
    }
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    if (controls) {
      controls.target.copy(target);
      controls.update();
    }
    // `radio`/`centroY` cambian en cada milímetro: el reencuadre depende del escalón.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vista, reinicio, escalon, modo, camaraActual, controlesActuales, size.width, size.height, get]);

  return null;
}

export function Escenario({
  children,
  radio,
  centroY,
  vista,
  modo,
  reinicio,
  autoRotar = false,
  piso = true,
  className,
}: {
  children: ReactNode;
  /** Radio de la esfera que envuelve el modelo, en unidades de escena. */
  radio: number;
  centroY: number;
  vista: Vista;
  modo: Modo;
  reinicio: number;
  autoRotar?: boolean;
  piso?: boolean;
  className?: string;
}) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const tecnico = modo === "tecnico";
  return (
    <Canvas
      className={className}
      dpr={[1, 2]}
      gl={{ antialias: true, preserveDrawingBuffer: true }}
      frameloop="always"
      aria-label="Vista 3D del producto"
      role="img"
    >
      <color attach="background" args={[tecnico ? "#ffffff" : "#f4f6fa"]} />
      {tecnico ? (
        <OrthographicCamera makeDefault position={[3, 3, 3]} zoom={100} />
      ) : (
        <PerspectiveCamera makeDefault position={[3, 3, 3]} fov={32} />
      )}
      <ControlCamara vista={vista} radio={radio} centroY={centroY} reinicio={reinicio} modo={modo} />
      <ambientLight intensity={tecnico ? 1.4 : 0.55} />
      {!tecnico && (
        <>
          <directionalLight position={[4, 7, 5]} intensity={1.6} />
          <directionalLight position={[-5, 3, -3]} intensity={0.45} />
          <Environment resolution={256} frames={1}>
            <Lightformer form="rect" intensity={2.4} position={[0, 5, -6]} scale={[12, 4, 1]} />
            <Lightformer form="rect" intensity={1.4} position={[-6, 2, 1]} rotation-y={Math.PI / 2} scale={[8, 3, 1]} />
            <Lightformer form="rect" intensity={1.2} position={[6, 3, 2]} rotation-y={-Math.PI / 2} scale={[8, 3, 1]} />
            <Lightformer form="circle" intensity={3} position={[0, 8, 0]} rotation-x={Math.PI / 2} scale={4} />
          </Environment>
        </>
      )}
      {children}
      {piso && (
        <>
          <Grid
            position={[0, -0.002, 0]}
            args={[40, 40]}
            cellSize={0.1}
            cellThickness={0.6}
            cellColor={tecnico ? "#dde3ee" : "#d6dbe6"}
            sectionSize={1}
            sectionThickness={1}
            sectionColor={tecnico ? "#aab6cc" : "#b7bfd3"}
            fadeDistance={Math.max(14, radio * 14)}
            fadeStrength={1.6}
            infiniteGrid
          />
          {!tecnico && <ContactShadows position={[0, 0, 0]} opacity={0.32} scale={radio * 5} blur={2.4} far={radio * 2} resolution={512} />}
        </>
      )}
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.12}
        autoRotate={autoRotar}
        autoRotateSpeed={0.8}
        minDistance={radio * 0.8}
        maxDistance={radio * 8}
        maxPolarAngle={Math.PI * 0.52}
      />
    </Canvas>
  );
}
