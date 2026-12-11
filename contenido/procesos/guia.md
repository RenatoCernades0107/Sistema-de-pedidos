## Qué es esta biblioteca

Es el manual de cómo trabaja Plexiacril. Junta dos documentos que en el Perú suelen ir por separado:

- **MAPRO (Manual de Procedimientos):** cómo se hace cada cosa, paso a paso. Aquí son las fichas de proceso.
- **MOF (Manual de Organización y Funciones):** qué puestos hay y qué le toca a cada uno. Aquí son las fichas de puesto.

En la práctica habrá diferencias con lo escrito. Cuando aparezca una, se corrige el trabajo o se corrige el documento, nunca se deja la diferencia.

## Cómo está ordenada

Tres niveles, de lo general a lo particular, cada uno con su código:

| Nivel | Ejemplo | Código |
|---|---|---|
| Macroproceso | Procesos operativos | `OPR` |
| Proceso | Ventas | `OPR-03` |
| Subproceso | Cotizar | `OPR-03.02` |
| Paso | Envía la cotización | paso 5 de `OPR-03.02` |

Los macroprocesos son los tres del mapa: **estratégicos** (`EST`, dan el rumbo), **operativos** (`OPR`, la cadena que le da valor al cliente) y **de apoyo** (`APO`, dan los recursos).

## Las herramientas, en simple

| Herramienta | Qué responde | Dónde está |
|---|---|---|
| **Mapa de procesos** | ¿Qué hace la empresa? | Inicio de la biblioteca |
| **SIPOC** | ¿De quién recibe, qué recibe, qué hace, qué entrega y a quién? | Ficha de cada proceso |
| **Diagrama de carriles** | ¿Quién hace cada paso y en qué orden? Cada fila es una persona o puesto | Ficha de cada proceso, por subproceso |
| **Procedimiento** | ¿Cómo se hace exactamente? Con controles y en qué sistema | Debajo de cada diagrama |
| **Matriz RACI** | ¿Quién lo hace, quién aprueba, a quién se consulta, a quién se informa? | Ficha del proceso y matriz global |
| **Indicadores** | ¿Cómo sabemos si funciona? | Ficha del proceso |
| **Control de versiones** | ¿Esta es la versión vigente? ¿Cuándo se revisa? | Arriba de cada ficha |
| **Escala de niveles** | ¿Cuánta autonomía tiene un puesto? | Puestos |

### Las letras RACI

- **R — Responsable:** lo hace. Puede haber varios.
- **A — Aprueba:** responde por el resultado. **Uno solo** por actividad: si hay dos, no hay ninguno.
- **C — Consultado:** se le pregunta antes o durante.
- **I — Informado:** se le avisa del resultado.

### Las marcas de la ficha

- **Control** (verde): lo que se verifica antes de seguir.
- **Por validar** (ámbar): lo que la empresa aún no confirmó. Es la lista de tareas de la próxima revisión.
- **Estado del proceso:** *Pendiente* (solo tiene objetivo y dueño), *Borrador* (escrito, falta validar), *Documentado* (validado y aprobado).

## Agregar un proceso

1. **Ubicarlo en el mapa.** ¿Es estratégico, operativo o de apoyo? Toma el siguiente número libre: `OPR-06`, `APO-06`…
2. **Nombrar al dueño.** Un solo puesto, normalmente una jefatura (N4). Responde por el proceso y lo mantiene al día.
3. **Fijar el alcance.** Con qué evento empieza, con cuál termina, qué incluye y qué no.
4. **Llenar el SIPOC.** Proveedores, entradas, salidas y clientes. Si una salida no tiene cliente, sobra.
5. **Partirlo en subprocesos.** De 2 a 6 tramos, cada uno con un resultado propio (`OPR-06.01`, `OPR-06.02`…).
6. **Escribir los pasos de cada subproceso.** Uno por acción, empezando por el verbo ("Revisa", "Envía"), con quién lo hace, en qué sistema, qué deja registrado y qué se controla.
7. **Marcar el RACI.** Exactamente una A y al menos una R por subproceso; todo el que hace un paso tiene letra.
8. **Definir 3 a 5 indicadores** con su fórmula, meta y fuente.
9. **Revisarlo con quienes lo hacen** y marcar *Por validar* lo que no esté confirmado.
10. **Aprobarlo** y poner fecha de vigencia y de próxima revisión.

Las reglas del paso 7 se comprueban solas: si una actividad queda sin aprobador o un paso lo hace alguien sin letra en el RACI, las pruebas del sistema fallan y no se publica.

## Agregar un puesto

1. **Elegir el área** (Logística, Importaciones, Operaciones, Atención al Cliente, Administración y Finanzas).
2. **Elegir el nivel** con la escala: N1 Operativo, N2 Asistente/Analista, N3 Encargado/Supervisor, N4 Jefatura. El nivel ya fija su autonomía, lo que decide y a quién supervisa.
3. **Ponerle código:** `ÁREA-NIVEL-NN`, con el siguiente número libre. Ejemplo: el segundo asesor de ventas distinto sería `ATC-N2-02`.
4. **Escribir su propósito** en una frase y sus competencias.
5. **Decir a quién reporta** y con qué rol entra a la app (Administración, Logística, Operaciones o Ventas).
6. **Darle letras en el RACI** de los subprocesos donde participa. Sus funciones en la ficha salen de ahí: no se escriben a mano.

Si un puesto nuevo no tiene ninguna letra en el RACI, todavía no tiene funciones: hay que escribir o actualizar el proceso donde va a trabajar.

> Dos personas que hacen lo mismo ocupan **el mismo puesto**: no se crea un puesto por persona.

## Agregar una guía de uso

La ficha del proceso dice **qué** se hace, **quién** y **cuándo**. La guía de uso enseña **cómo** se hace en la pantalla, clic por clic, a quien lo hace por primera vez. Una guía cuelga de un subproceso; un subproceso puede tener varias guías o ninguna (los pasos que no pasan por el sistema no la necesitan).

1. **Elegir la tarea.** Una por guía, con un resultado claro: "Crear y enviar una cotización", no "Cotizaciones".
2. **Hacerla de verdad en la app** y anotar cada clic con el nombre exacto del botón o del campo, como aparece en pantalla.
3. **Agruparla en partes** de 1 a 4 pasos: elegir al cliente, agregar productos, enviar…
4. **Tomar las capturas** de la pantalla real y guardarlas en `public/guias/<la-guía>/`, numeradas (`01-lista.png`). Sin datos de clientes reales a la vista.
5. **Marcar los consejos y los cuidados.** Consejo: lo que ahorra tiempo. Cuidado: lo que tiene consecuencia y no se deshace.
6. **Escribir los problemas comunes** y qué hacer con cada uno.
7. **Escribir la línea corta de cada paso** (`corto`), para la hoja rápida que se imprime en una hoja A4, y marcar con `enHoja` hasta 3 capturas que también salen en ella.
8. **Citarla desde la ficha:** en cada paso del procedimiento que se hace con ella va `guia: "<la-guía>"`; ahí aparece el enlace "Ver cómo se hace en el sistema".

Cuando la pantalla cambia, se corrige el texto y se rehacen las capturas, con la fecha nueva en `revisada`. Las pruebas fallan si una guía cita un subproceso o una captura que no existe.

## Cada cuánto se revisa

Cada proceso se revisa al menos **una vez al año**, o antes si cambia la forma de trabajar o la app. Se sigue el ciclo de mejora continua (PHVA):

1. **Planear:** el dueño revisa la ficha, los indicadores y los puntos por validar.
2. **Hacer:** se aplican los cambios con el equipo.
3. **Verificar:** se miran los indicadores del periodo siguiente.
4. **Actuar:** se deja el cambio en una versión nueva, con su fecha en el historial.
