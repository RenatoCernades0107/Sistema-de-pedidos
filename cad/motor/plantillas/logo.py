"""
Plantilla «logo»: figura encajonada, con la forma de un logo o una forma simple.

`forma` elige la figura: «logo» (un contorno sacado del plano, lo de abajo),
«rectangulo» (`ancho × alto`, esquinas de `radio_esquinas`) u «ovalo»
(`ancho × alto`; con los dos iguales, un círculo). El código sigue siendo
«logo» para no romper los diseños guardados.

El contorno es el que extrae el chat de un PDF vectorial (`extraer_contorno_pdf`
en la app, tabla `cad_contornos`): una o varias formas cerradas, ya a su medida
en mm. Cada forma exterior (con sus agujeros) da tres piezas:

  - **Frontal** (`frontal_<n>`): la forma, de `espesor_frontal`. Va arriba.
  - **Lateral** (`lateral_<n>`): una tira de `perímetro × profundidad`, de
    `espesor_lateral`, que se curva siguiendo el borde (y el de los agujeros). Se
    corta plana —así sale en el despiece, el DXF y el costo— y en el 3D se arma
    como una pared por dentro del borde, entre el fondo y el frontal.
  - **Fondo** (`fondo_<n>`, con `con_fondo`): la misma forma, de `espesor_fondo`
    (el MDF que va atornillado a la pared). Va abajo.

Con `frontal = "por_partes"` el frontal no es una pieza sino un MOSAICO: cada
zona que encierran las líneas del dibujo (una franja, una letra, el ®) es una
pieza `frontal_<n>_<k>` y juntas llenan la silueta, sin huecos. Es el frente de
un letrero transiluminado de acrílicos de colores: a cada zona se le pone su
color con `cambiar_piezas`. La tira lateral y el fondo siguen el borde de afuera.

Un logo dibujado solo con líneas (sin relleno; ver `contorno.py`) también sale:
su silueta es el borde de afuera de las zonas que encierran sus líneas.

Convención de armado: acostado, como se lee (X a la derecha, Y hacia arriba), el
fondo en z ∈ [0, espesor_fondo], la pared encima por `profundidad` y el frontal
sobre la pared. El conjunto mide lo que el contorno × (fondo + profundidad +
frontal).

Los datos del contorno (`contorno_datos`, JSON `{ancho_mm, alto_mm, trazos}`)
no salen en el esquema ni en los parámetros normalizados: la app los añade a
cada pedido al motor a partir de `contorno` (el id del contorno guardado). Con
`contorno = "muestra"` y sin datos, se dibuja una forma de ejemplo.
"""

from __future__ import annotations

import json
from functools import lru_cache

from typing import Literal

from build123d import Axis, Compound, Edge, Face, Location, Solid, Vector, Wire, offset
from pydantic import Field
from pydantic.json_schema import SkipJsonSchema

from .base import Parametros, Pieza, Plantilla, cara_rectangulo, orientar, ubicar
from .formas import cara_redondeada
from .contorno import ContornoInvalido, Particion, caras_de_trazos, leer_contorno, particion_de_trazos
from .registro import registrar

#: El valor de `contorno` que dibuja la forma de ejemplo.
MUESTRA = "muestra"

#: Largo útil de una plancha grande (mm): una tira más larga se arma en tramos.
LARGO_PLANCHA_MM = 2440.0

# Una gota de 300 × 200 mm con cuatro Bézier (la elipse de siempre, k ≈ 0.5523).
_K = 0.5523
_MUESTRA_DATOS = json.dumps(
    {
        "ancho_mm": 300,
        "alto_mm": 200,
        "trazos": [
            f"M 300 100 C 300 {100 + 100 * _K} {150 + 150 * _K} 200 150 200 "
            f"C {150 - 150 * _K} 200 0 {100 + 100 * _K} 0 100 "
            f"C 0 {100 - 100 * _K} {150 - 150 * _K} 0 150 0 "
            f"C {150 + 150 * _K} 0 300 {100 - 100 * _K} 300 100 Z"
        ],
    }
)


class ParametrosLogo(Parametros):
    forma: Literal["logo", "rectangulo", "ovalo"] = Field(
        "logo",
        title="Forma",
        description="«logo»: la forma del logo sacado del plano. «rectangulo» u «ovalo»: una figura sin logo.",
    )
    ancho: float = Field(
        300, title="Ancho", description="Sin logo: ancho de la figura, en mm (eje X).", ge=20, le=2400
    )
    alto: float = Field(
        200, title="Alto", description="Sin logo: alto de la figura, en mm (eje Y).", ge=20, le=2400
    )
    radio_esquinas: float = Field(
        0,
        title="Radio de las esquinas",
        description="Solo rectángulo: radio de sus esquinas, en mm (0 = vivas).",
        ge=0,
        le=1200,
    )
    frontal: Literal["entero", "por_partes"] = Field(
        "entero",
        title="Frontal",
        description=(
            "Solo con logo. «entero»: el frontal es una sola pieza con la forma. «por_partes»: cada zona que "
            "encierran las líneas del logo (franjas, letras, ®) es una pieza aparte, para armar el frente con "
            "acrílicos de colores; el color de cada zona se pone con cambiar_piezas."
        ),
    )
    contorno: str = Field(
        MUESTRA,
        title="Contorno",
        description=(
            "El contorno del logo sacado del plano (lo pone el chat al extraerlo del PDF). "
            "«muestra» dibuja una forma de ejemplo."
        ),
        min_length=1,
        max_length=64,
    )
    espesor_frontal: float = Field(
        3, title="Espesor del frontal", description="Grosor del frontal (la cara del logo), en mm.", ge=1, le=20
    )
    profundidad: float = Field(
        50,
        title="Profundidad",
        description="Alto de los laterales: la separación entre el fondo y el frontal, en mm.",
        ge=5,
        le=400,
    )
    espesor_lateral: float = Field(
        3, title="Espesor de los laterales", description="Grosor de la tira lateral, en mm.", ge=1, le=10
    )
    con_fondo: bool = Field(True, title="Con fondo", description="Agrega el fondo (la misma forma) detrás de los laterales.")
    espesor_fondo: float = Field(
        12, title="Espesor del fondo", description="Grosor del fondo, en mm (el MDF suele ser de 12 o 15).", ge=1, le=30
    )
    #: Los datos del contorno, que añade la app. No es un parámetro que se edite.
    contorno_datos: SkipJsonSchema[str] = Field("", exclude=True, max_length=2_200_000)

    def datos(self) -> str:
        if self.contorno_datos:
            return self.contorno_datos
        if self.contorno == MUESTRA:
            return _MUESTRA_DATOS
        raise ContornoInvalido(
            f"No llegaron los datos del contorno «{self.contorno}». Vuelve a extraerlo del plano con "
            "`extraer_contorno_pdf` y usa el nombre que te devuelva."
        )

    def por_partes(self) -> bool:
        return self.forma == "logo" and self.frontal == "por_partes"

    def particion(self) -> Particion:
        return _particion_cache(self.datos())

    def caras(self) -> list[Face]:
        if self.por_partes():
            return list(self.particion().siluetas)
        if self.forma == "rectangulo":
            return [cara_redondeada(self.ancho, self.alto, min(self.radio_esquinas, self.ancho / 2, self.alto / 2))]
        if self.forma == "ovalo":
            return [_ovalo(self.ancho, self.alto)]
        return _caras(self.datos())

    def comprobar(self) -> list[tuple[str, str]]:
        try:
            caras = self.caras()
        except ContornoInvalido as e:
            return [("contorno", str(e))]
        for i, cara in enumerate(caras, 1):
            try:
                _pared(cara, self.espesor_lateral, self.profundidad)
            except ValueError:
                return [
                    (
                        "espesor_lateral",
                        f"La forma {i} del logo es demasiado angosta para una tira lateral de "
                        f"{self.espesor_lateral:g} mm.",
                    )
                ]
        return []


@lru_cache(maxsize=8)
def _caras_cache(datos: str) -> tuple[Face, ...]:
    if _tiene_lineas(datos):
        return tuple(_particion_cache(datos).siluetas)
    return tuple(caras_de_trazos(leer_contorno(datos)["trazos"]))


@lru_cache(maxsize=8)
def _particion_cache(datos: str) -> Particion:
    return particion_de_trazos(leer_contorno(datos)["trazos"])


def _caras(datos: str) -> list[Face]:
    return list(_caras_cache(datos))


def _ovalo(ancho: float, alto: float) -> Face:
    """Óvalo `ancho × alto` con la esquina de su caja en el origen (círculo real si son iguales)."""
    if abs(ancho - alto) < 1e-9:
        borde = Edge.make_circle(ancho / 2)
    else:
        mayor, menor = max(ancho, alto) / 2, min(ancho, alto) / 2
        borde = Edge.make_ellipse(mayor, menor)
        if alto > ancho:
            borde = borde.rotate(Axis.Z, 90)
    return orientar(Face(Wire([borde]))).moved(Location((ancho / 2, alto / 2, 0)))


def _perimetro(cara: Face) -> float:
    return cara.outer_wire().length + sum(w.length for w in cara.inner_wires())


@lru_cache(maxsize=64)
def _pared(cara: Face, espesor: float, alto: float) -> Solid | Compound:
    """La tira lateral ya curvada: una pared de `espesor` por dentro del borde de la forma, de `alto`."""
    exterior = Solid.extrude(cara, Vector(0, 0, alto))
    try:
        interior = offset(cara, amount=-espesor)
        caras_interior = list(interior.faces())
    except Exception as e:  # OCC falla con formas más angostas que el doble del espesor
        raise ValueError("La forma es demasiado angosta para esa tira.") from e
    if not caras_interior or sum(c.area for c in caras_interior) <= 0:
        raise ValueError("La forma es demasiado angosta para esa tira.")
    pared = exterior
    for c in caras_interior:
        pared = pared.cut(Solid.extrude(c, Vector(0, 0, alto)))
    solidos = pared.solids()
    if not solidos or not all(s.is_valid for s in solidos):
        raise ValueError("La pared de la tira no salió como un sólido.")
    # Una forma con agujeros da una pared por borde (la de afuera y la de cada agujero).
    return solidos[0] if len(solidos) == 1 else Compound(children=list(solidos))


def _caja(caras: list[Face]) -> tuple[float, float, float, float]:
    cajas = [c.bounding_box() for c in caras]
    return (
        min(b.min.X for b in cajas),
        min(b.min.Y for b in cajas),
        max(b.max.X for b in cajas),
        max(b.max.Y for b in cajas),
    )


def construir(p: ParametrosLogo) -> list[Pieza]:
    caras = p.caras()
    x0, y0, x1, y1 = _caja(caras)
    # El conjunto centrado en X e Y, como el letrero.
    ox, oy = -(x0 + x1) / 2, -(y0 + y1) / 2
    ef = p.espesor_fondo if p.con_fondo else 0.0
    z_frontal = ef + p.profundidad
    varias = len(caras) > 1

    zonas = p.particion().zonas if p.por_partes() else None

    piezas: list[Pieza] = []
    for i, cara in enumerate(caras, 1):
        sufijo = f" {i}" if varias else ""
        if zonas is None:
            piezas.append(
                Pieza(f"frontal_{i}", f"Frontal{sufijo}", cara, p.espesor_frontal, [ubicar((ox, oy, z_frontal), (1, 0, 0), (0, 0, 1))])
            )
        else:
            for k, zona in enumerate(zonas[i - 1], 1):
                # Dónde está la zona en el conjunto (desde la esquina de abajo a la izquierda): para ubicarla.
                b = zona.bounding_box()
                cx, cy = (b.min.X + b.max.X) / 2 - x0, (b.min.Y + b.max.Y) / 2 - y0
                piezas.append(
                    Pieza(
                        f"frontal_{i}_{k}",
                        f"Frontal{sufijo} · zona {k} (centro en x {cx:.0f}, y {cy:.0f} mm)",
                        zona,
                        p.espesor_frontal,
                        [ubicar((ox, oy, z_frontal), (1, 0, 0), (0, 0, 1))],
                    )
                )
        largo = _perimetro(cara)
        piezas.append(
            Pieza(
                f"lateral_{i}",
                f"Lateral{sufijo} (tira curvada de {largo:.0f} mm)",
                cara_rectangulo(largo, p.profundidad),
                p.espesor_lateral,
                [ubicar((ox, oy, ef), (1, 0, 0), (0, 0, 1))],
                armado=lambda e, cara=cara, alto=p.profundidad: _pared(cara, e, alto),
            )
        )
        if p.con_fondo:
            piezas.append(
                Pieza(f"fondo_{i}", f"Fondo{sufijo}", cara, p.espesor_fondo, [ubicar((ox, oy, 0), (1, 0, 0), (0, 0, 1))])
            )
    return piezas


@lru_cache(maxsize=8)
def _tiene_lineas(datos: str) -> bool:
    """Si el contorno trae líneas abiertas (un dibujo hecho con trazos)."""
    return any(not t.rstrip().endswith("Z") for t in leer_contorno(datos)["trazos"])


def medidas(p: ParametrosLogo) -> tuple[float, float, float]:
    x0, y0, x1, y1 = _caja(p.caras())
    return (x1 - x0, y1 - y0, (p.espesor_fondo if p.con_fondo else 0) + p.profundidad + p.espesor_frontal)


def avisos(p: ParametrosLogo) -> list[dict[str, str]]:
    salida = []
    if p.forma == "logo" and (p.por_partes() or _tiene_lineas(p.datos())):
        sueltas = p.particion().lineas_sueltas
        if sueltas:
            salida.append(
                {
                    "nivel": "aviso",
                    "codigo": "lineas_sueltas",
                    "mensaje": (
                        f"{sueltas} línea(s) del dibujo no cierran ninguna zona y no se usaron (cotas, marcas o "
                        "trazos que no llegan a otra línea). Si alguna debía separar dos zonas, el plano no la "
                        "cierra: revísalo en el render."
                    ),
                }
            )
    for i, cara in enumerate(p.caras(), 1):
        largo = _perimetro(cara)
        if largo > LARGO_PLANCHA_MM:
            salida.append(
                {
                    "nivel": "aviso",
                    "codigo": "tira_larga",
                    "mensaje": (
                        f"La tira lateral {i} mide {largo:.0f} mm: no entra entera en una plancha de "
                        f"{LARGO_PLANCHA_MM:.0f} mm y se arma en tramos."
                    ),
                    "pieza": f"lateral_{i}",
                }
            )
    return salida


LOGO = registrar(
    Plantilla(
        codigo="logo",
        nombre="Figura encajonada",
        familia="letreros",
        version=2,
        descripcion=(
            "Figura encajonada, con logo (contorno sacado del plano PDF) o sin logo (rectángulo u óvalo): "
            "frontal con la forma, tira lateral curvada por el borde y fondo opcional (p. ej. MDF). "
            "Con frontal «por_partes», el frente es un mosaico: una pieza por zona del logo (franjas, letras), "
            "cada una de su color."
        ),
        modelo=ParametrosLogo,
        construir=construir,
        dimensiones_esperadas=medidas,
        avisos=avisos,
    )
)
