import { ACTORES_EXTERNOS, AREAS, NIVELES } from "./estructura";
import { aprueba, hace } from "./consultas";
import type { Guia, Proceso, Puesto } from "./tipos";

/**
 * Las reglas que mantienen la biblioteca en orden. Las corre `validar.test.ts`,
 * así que un cambio que deje una actividad sin dueño o un paso hecho por un
 * puesto que no existe no pasa las pruebas.
 *
 * Devuelve la lista de problemas, en castellano y con el código de lo que falla.
 */
export function validarBiblioteca(procesos: Proceso[], puestos: Puesto[]): string[] {
  const errores: string[] = [];
  const codigosPuesto = new Set(puestos.map((p) => p.codigo));
  const codigosProceso = new Set(procesos.map((p) => p.codigo));

  // Puestos: código único y con el formato ÁREA-NIVEL-NN que coincide con su área y nivel.
  const vistos = new Set<string>();
  for (const p of puestos) {
    if (vistos.has(p.codigo)) errores.push(`Puesto ${p.codigo}: código repetido`);
    vistos.add(p.codigo);
    if (!(p.area in AREAS)) errores.push(`Puesto ${p.codigo}: área ${p.area} no existe`);
    if (!(p.nivel in NIVELES)) errores.push(`Puesto ${p.codigo}: nivel ${p.nivel} no existe`);
    if (!new RegExp(`^${p.area}-${p.nivel}-\\d{2}$`).test(p.codigo))
      errores.push(`Puesto ${p.codigo}: el código debe ser ${p.area}-${p.nivel}-NN`);
    if (p.reportaA === null && p.nivel !== "N5") errores.push(`Puesto ${p.codigo}: solo la Dirección no reporta a nadie`);
    if (p.reportaA !== null && !codigosPuesto.has(p.reportaA))
      errores.push(`Puesto ${p.codigo}: reporta a ${p.reportaA}, que no existe`);
    if (p.codigo in ACTORES_EXTERNOS) errores.push(`Puesto ${p.codigo}: choca con un actor externo`);
  }

  // Procesos: código único con formato, dueño que existe y relaciones a procesos que existen.
  const vistosProc = new Set<string>();
  for (const pr of procesos) {
    if (vistosProc.has(pr.codigo)) errores.push(`Proceso ${pr.codigo}: código repetido`);
    vistosProc.add(pr.codigo);
    if (!new RegExp(`^${pr.macro}-\\d{2}$`).test(pr.codigo)) errores.push(`Proceso ${pr.codigo}: el código debe ser ${pr.macro}-NN`);
    if (!codigosPuesto.has(pr.dueno)) errores.push(`Proceso ${pr.codigo}: el dueño ${pr.dueno} no existe`);
    for (const r of pr.relacionados)
      if (!codigosProceso.has(r.codigo)) errores.push(`Proceso ${pr.codigo}: se relaciona con ${r.codigo}, que no existe`);
    if (pr.estado !== "pendiente" && !pr.detalle) errores.push(`Proceso ${pr.codigo}: está «${pr.estado}» pero no tiene detalle`);

    const d = pr.detalle;
    if (!d) continue;
    if (!codigosPuesto.has(d.control.aprobadoPor))
      errores.push(`Proceso ${pr.codigo}: lo aprueba ${d.control.aprobadoPor}, que no existe`);
    if (d.control.historial[0]?.version !== d.control.version)
      errores.push(`Proceso ${pr.codigo}: la versión ${d.control.version} no es la primera del historial`);

    const vistosSub = new Set<string>();
    d.subprocesos.forEach((s, i) => {
      const donde = `Subproceso ${s.codigo}`;
      const esperado = `${pr.codigo}.${String(i + 1).padStart(2, "0")}`;
      if (s.codigo !== esperado) errores.push(`${donde}: debería llamarse ${esperado} (va en el orden del proceso)`);
      if (vistosSub.has(s.codigo)) errores.push(`${donde}: código repetido`);
      vistosSub.add(s.codigo);

      // RACI: exactamente una A y al menos una R, todos puestos que existen.
      const letras = Object.entries(s.raci);
      for (const [puesto] of letras)
        if (!codigosPuesto.has(puesto)) errores.push(`${donde}: el RACI nombra a ${puesto}, que no es un puesto`);
      const aprueban = letras.filter(([, l]) => aprueba(l)).length;
      if (aprueban !== 1) errores.push(`${donde}: tiene ${aprueban} A en el RACI; debe tener exactamente una`);
      if (!letras.some(([, l]) => hace(l))) errores.push(`${donde}: nadie es R en el RACI`);

      // Pasos: cada actor existe, y si es un puesto tiene letra en el RACI.
      if (s.pasos.length === 0) errores.push(`${donde}: no tiene pasos`);
      s.pasos.forEach((p, j) => {
        const paso = `${donde} paso ${j + 1}`;
        const esPuesto = codigosPuesto.has(p.actor);
        if (!esPuesto && !(p.actor in ACTORES_EXTERNOS)) errores.push(`${paso}: ${p.actor} no es un puesto ni un actor externo`);
        if (esPuesto && !s.raci[p.actor]) errores.push(`${paso}: ${p.actor} hace el paso pero no está en el RACI`);
        if (p.tipo === "decision" && !p.salidas?.length) errores.push(`${paso}: una decisión necesita sus salidas`);
      });

      // Cada R hace al menos un paso: si no, sobra en el RACI o falta el paso.
      for (const [puesto, l] of letras)
        if (hace(l) && !s.pasos.some((p) => p.actor === puesto))
          errores.push(`${donde}: ${puesto} es R pero no hace ningún paso`);
    });
  }

  return errores;
}

/**
 * Las reglas de las guías de uso: cada guía cuelga de un subproceso que existe,
 * es para puestos que existen, y cada paso que cita una guía cita una que existe.
 * Que las capturas existan lo comprueba la prueba, que sí puede leer `public/`.
 */
export function validarGuias(guias: Guia[], procesos: Proceso[], puestos: Puesto[]): string[] {
  const errores: string[] = [];
  const codigosPuesto = new Set(puestos.map((p) => p.codigo));
  const subprocesos = new Set(procesos.flatMap((p) => p.detalle?.subprocesos.map((s) => s.codigo) ?? []));
  const slugs = new Set<string>();

  for (const g of guias) {
    const donde = `Guía ${g.slug}`;
    if (slugs.has(g.slug)) errores.push(`${donde}: slug repetido`);
    slugs.add(g.slug);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(g.slug)) errores.push(`${donde}: el slug va en minúsculas y con guiones`);
    if (!subprocesos.has(g.subproceso)) errores.push(`${donde}: cuelga de ${g.subproceso}, que no es un subproceso escrito`);
    for (const c of g.paraQuien) if (!codigosPuesto.has(c)) errores.push(`${donde}: es para ${c}, que no es un puesto`);
    if (g.partes.length === 0 || g.partes.some((p) => p.pasos.length === 0)) errores.push(`${donde}: tiene una parte sin pasos`);
    const pasos = g.partes.flatMap((p) => p.pasos);
    for (const p of pasos) {
      if (!p.corto.trim()) errores.push(`${donde}: el paso «${p.titulo}» no tiene su línea para la hoja rápida`);
      if (p.enHoja && !p.captura) errores.push(`${donde}: el paso «${p.titulo}» va con captura en la hoja rápida pero no tiene captura`);
    }
    // La hoja rápida tiene que caber en una o dos hojas: pocas capturas.
    if (pasos.filter((p) => p.enHoja).length > 3) errores.push(`${donde}: más de 3 capturas en la hoja rápida`);
  }

  for (const g of guias)
    for (const s of g.siguientes ?? []) if (!slugs.has(s)) errores.push(`Guía ${g.slug}: sigue con ${s}, que no existe`);

  for (const pr of procesos)
    for (const s of pr.detalle?.subprocesos ?? [])
      s.pasos.forEach((p, j) => {
        if (p.guia && !slugs.has(p.guia)) errores.push(`Subproceso ${s.codigo} paso ${j + 1}: cita la guía ${p.guia}, que no existe`);
      });

  return errores;
}
