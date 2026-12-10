"""
Contornos vectoriales (logos) sacados de un PDF: de los trazos SVG a caras planas.

Un contorno es `{ancho_mm, alto_mm, trazos}`: cada trazo es un `d` de SVG con
`M`, `L`, `C` y `Z`, en milímetros, con el origen abajo a la izquierda y la Y
hacia arriba (lo arma `lib/pdf-vector.ts` en la app). Lo usan la plantilla
«logo» y el sandbox del diseño libre (`sandbox/diseno.py`).

Un subtrazado con `Z` es una forma cerrada (un relleno del PDF). Uno sin `Z` es
una línea abierta (un trazo del dibujo: el borde o las franjas de un logo
dibujado solo con líneas); no se cierra a la fuerza. Con líneas abiertas, las
formas salen de las zonas que encierran todas las líneas juntas
(`particion_de_trazos`).
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from typing import Any

from build123d import Compound, Edge, Face, Location, Vector, Wire
from OCP.BRepAlgoAPI import BRepAlgoAPI_Splitter
from OCP.collections import List_TopoDS_Shape as TopTools_ListOfShape

from .base import con_agujeros, orientar

#: Muestras por trazo para decidir qué trazo está dentro de cuál.
MUESTRAS = 48
_TOL = 1e-6
_FICHA = re.compile(r"[MLCZ]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")


class ContornoInvalido(ValueError):
    """Los datos del contorno no tienen la forma esperada o no dan formas cerradas."""


#: Un subtrazado se cierra solo si termina a menos de esto de donde empezó (mm).
TOL_CIERRE = 0.01
#: Área mínima (mm²) de una forma o de una zona: lo de menos es una línea ida y vuelta o una astilla.
AREA_MIN = 0.5


@dataclass
class Subtrazado:
    """Un subtrazado de un `d` de SVG: sus aristas y si está cerrado (con `Z` o volviendo al inicio)."""

    aristas: list[Edge]
    cerrado: bool


def subtrazados_de(d: str) -> list[Subtrazado]:
    """
    Los subtrazados de un `d` de SVG con `M`, `L`, `C` y `Z` (en mm). Uno sin `Z`
    es una LÍNEA ABIERTA (un trazo de dibujo), salvo que termine donde empezó: no
    se le inventa un cierre.
    """
    fichas = _FICHA.findall(d)
    salida: list[Subtrazado] = []
    i = 0
    inicio = actual = None
    aristas: list[Edge] = []

    def numeros(n: int) -> list[float]:
        nonlocal i
        if i + n > len(fichas):
            raise ContornoInvalido("Un trazo del contorno está incompleto.")
        try:
            valores = [float(f) for f in fichas[i : i + n]]
        except ValueError:
            raise ContornoInvalido("Un trazo del contorno trae una orden donde se esperaba un número.") from None
        i += n
        return valores

    def unir(destino: tuple[float, float]) -> None:
        nonlocal actual
        if math.hypot(destino[0] - actual[0], destino[1] - actual[1]) > _TOL:
            aristas.append(Edge.make_line(Vector(*actual, 0), Vector(*destino, 0)))
        actual = destino

    def terminar(cerrado: bool) -> None:
        nonlocal aristas
        if aristas:
            if not cerrado and math.hypot(actual[0] - inicio[0], actual[1] - inicio[1]) <= TOL_CIERRE:
                unir(inicio)
                cerrado = True
            salida.append(Subtrazado(aristas, cerrado))
        aristas = []

    while i < len(fichas):
        ficha = fichas[i]
        i += 1
        if ficha == "M":
            terminar(False)
            x, y = numeros(2)
            inicio = actual = (x, y)
        elif actual is None:
            raise ContornoInvalido("Un trazo del contorno no empieza con M.")
        elif ficha == "L":
            x, y = numeros(2)
            unir((x, y))
        elif ficha == "C":
            x1, y1, x2, y2, x, y = numeros(6)
            puntos = [actual, (x1, y1), (x2, y2), (x, y)]
            if max(math.hypot(px - actual[0], py - actual[1]) for px, py in puntos) > _TOL:
                aristas.append(Edge.make_bezier(*(Vector(px, py, 0) for px, py in puntos)))
            actual = (x, y)
        elif ficha == "Z":
            unir(inicio)
            terminar(True)
            # Tras `Z`, un trazo sin `M` sigue desde el inicio.
            actual = inicio
        else:
            raise ContornoInvalido(f"Un trazo del contorno trae «{ficha}» donde se esperaba una orden.")
    terminar(False)
    return salida


def aristas_de_trazo(d: str) -> list[Edge]:
    """Todas las aristas de un trazo `d` de SVG (en mm), de todos sus subtrazados."""
    return [a for s in subtrazados_de(d) for a in s.aristas]


def _poligono_de(alambre: Wire) -> list[tuple[float, float]]:
    return [(p.X, p.Y) for p in (alambre.position_at(k / MUESTRAS) for k in range(MUESTRAS))]


def _area_poligono(pts: list[tuple[float, float]]) -> float:
    n = len(pts)
    return abs(sum(pts[k][0] * pts[(k + 1) % n][1] - pts[(k + 1) % n][0] * pts[k][1] for k in range(n))) / 2


def _dentro(punto: tuple[float, float], pts: list[tuple[float, float]]) -> bool:
    """Punto en polígono (par-impar)."""
    x, y = punto
    dentro = False
    n = len(pts)
    for k in range(n):
        x0, y0 = pts[k]
        x1, y1 = pts[(k + 1) % n]
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0:
            dentro = not dentro
    return dentro


@dataclass
class _Leido:
    """Un contorno ya leído: sus formas cerradas (con área) y sus líneas sueltas."""

    cerrados: list[Wire]
    lineas: list[Edge]

    @property
    def aristas(self) -> list[Edge]:
        return [a for w in self.cerrados for a in w.edges()] + self.lineas


def _leer_trazos(trazos: list[str]) -> _Leido:
    cerrados: list[Wire] = []
    lineas: list[Edge] = []
    for d in trazos:
        for s in subtrazados_de(d):
            if not s.cerrado:
                lineas.extend(s.aristas)
                continue
            try:
                alambre = Wire(s.aristas)
            except Exception:
                raise ContornoInvalido("Un trazo cerrado del contorno no forma un borde continuo.") from None
            # Una «forma» sin área (una línea que va y vuelve, como las que cerraba a la fuerza la
            # extracción de antes) es una línea de dibujo, no una pieza.
            if _area_poligono(_poligono_de(alambre)) < AREA_MIN:
                lineas.extend(s.aristas)
            else:
                cerrados.append(alambre)
    if not cerrados and not lineas:
        raise ContornoInvalido("El contorno no trae ningún trazo con largo.")
    return _Leido(cerrados, lineas)


def _cara(alambre: Wire, agujeros: list[Wire] | None = None) -> Face:
    try:
        cara = orientar(Face(alambre, agujeros or []))
    except Exception:
        raise ContornoInvalido(
            "Una forma del contorno no se pudo convertir en pieza (su borde se cruza consigo mismo o no cierra)."
        ) from None
    if not cara.is_valid:
        raise ContornoInvalido("Una forma del contorno se cruza consigo misma: no sale como pieza.")
    return cara


def _caras_por_anidado(cerrados: list[Wire]) -> list[Face]:
    """Formas cerradas solamente: la profundidad par es una forma exterior, la impar un agujero."""
    poligonos = [_poligono_de(a) for a in cerrados]
    areas = [_area_poligono(p) for p in poligonos]
    contenedores = [
        [j for j in range(len(cerrados)) if j != i and areas[j] > areas[i] and _dentro(poligonos[i][0], poligonos[j])]
        for i in range(len(cerrados))
    ]
    agujeros: dict[int, list[Wire]] = {}
    exteriores: list[int] = []
    for i, cont in enumerate(contenedores):
        if len(cont) % 2 == 0:
            exteriores.append(i)
            agujeros.setdefault(i, [])
        else:
            # El agujero es del contenedor más pequeño (el más cercano).
            padre = min(cont, key=lambda j: areas[j])
            agujeros.setdefault(padre, []).append(cerrados[i])

    caras = []
    for i in sorted(exteriores, key=lambda k: min(p[0] for p in poligonos[k])):
        cara = _cara(cerrados[i])
        caras.append(con_agujeros(cara, agujeros[i]) if agujeros.get(i) else cara)
    return caras


@dataclass
class Particion:
    """
    Un dibujo partido en zonas: cada zona es un trozo del plano que encierran las
    líneas del dibujo (una franja, una letra, el ®), y cada silueta es el borde de
    afuera de un grupo de zonas que se tocan (sin agujeros: el frente es un mosaico).
    """

    siluetas: list[Face]
    #: Las zonas de cada silueta, en el mismo orden.
    zonas: list[list[Face]]
    #: Cuántas líneas sueltas no cerraron ninguna zona (cotas, marcas, trazos que no llegan).
    lineas_sueltas: int


def _tolerancia(lado: float) -> float:
    """Huelgo con que dos líneas que casi se tocan cuentan como unidas (mm)."""
    return min(1.0, max(0.05, lado * 5e-4))


def _limpia(cara: Face) -> Face:
    """La cara sin las aristas internas que deja la partición (líneas que no llegan a cerrar)."""
    agujeros = [w for w in cara.inner_wires() if w.edges() and w.is_closed and _area_poligono(_poligono_de(w)) >= AREA_MIN]
    return _cara(cara.outer_wire(), agujeros)


def _partir(aristas: list[Edge]) -> tuple[list[Face], Face | None, float]:
    """Parte un rectángulo más grande que el dibujo con todas sus líneas: (caras, cara de afuera, huelgo)."""
    caja = Compound(aristas).bounding_box()
    lado = max(caja.size.X, caja.size.Y)
    if lado <= 0:
        raise ContornoInvalido("El contorno no tiene tamaño.")
    margen = 0.1 * lado + 10
    centro = caja.center()
    rect = Face.make_rect(caja.size.X + 2 * margen, caja.size.Y + 2 * margen).moved(Location((centro.X, centro.Y, 0)))
    huelgo = _tolerancia(lado)

    argumentos, herramientas = TopTools_ListOfShape(), TopTools_ListOfShape()
    argumentos.Append(rect.wrapped)
    for a in aristas:
        herramientas.Append(a.wrapped)
    divisor = BRepAlgoAPI_Splitter()
    divisor.SetArguments(argumentos)
    divisor.SetTools(herramientas)
    divisor.SetFuzzyValue(huelgo)
    divisor.Build()
    if not divisor.IsDone():
        raise ContornoInvalido("No se pudieron cruzar las líneas del dibujo para sacar sus zonas.")
    caras = Compound(divisor.Shape()).faces()
    rb = rect.bounding_box()
    afuera = None
    dentro: list[Face] = []
    for c in caras:
        cb = c.outer_wire().bounding_box()
        # La cara que toca el borde del rectángulo es lo de afuera del dibujo.
        if cb.min.X <= rb.min.X + margen / 2 or cb.max.X >= rb.max.X - margen / 2:
            afuera = c
        else:
            dentro.append(c)
    return dentro, afuera, huelgo


def particion_de_trazos(trazos: list[str]) -> Particion:
    """
    Las zonas que encierran las líneas del contorno (rellenos y trazos), agrupadas
    por silueta. Sirve para un logo dibujado SOLO con líneas (el globo de un plano:
    su borde y sus franjas son trazos, sin relleno) y para cortar el frente en
    piezas de colores. Las líneas pueden cruzarse o acabar en otra (en T); las que
    no cierran nada se ignoran.
    """
    leido = _leer_trazos(trazos)
    aristas = leido.aristas
    caras, afuera, huelgo = _partir(aristas)
    zonas = [z for z in (_limpia(c) for c in caras) if z.area >= AREA_MIN]
    if not zonas or afuera is None:
        raise ContornoInvalido(
            "Las líneas del dibujo no encierran ninguna zona: son trazos abiertos que no se cierran entre sí. "
            "Revisa que la región tome el dibujo entero (con su borde) o pide el logo en vectorial."
        )
    siluetas = [
        _cara(w) for w in afuera.inner_wires() if w.edges() and w.is_closed and _area_poligono(_poligono_de(w)) >= AREA_MIN
    ]
    if not siluetas:
        raise ContornoInvalido("Las zonas del dibujo no tienen un borde exterior cerrado.")
    siluetas.sort(key=lambda s: s.bounding_box().min.X)
    grupos: list[list[Face]] = [[] for _ in siluetas]
    for z in zonas:
        punto = z.outer_wire().edges()[0] @ 0.5
        k = next((k for k, s in enumerate(siluetas) if s.is_inside(punto, huelgo * 2)), None)
        if k is not None:
            grupos[k].append(z)
    # Las zonas de arriba abajo y de izquierda a derecha, como se lee.
    for g in grupos:
        g.sort(key=lambda z: (-round(z.bounding_box().max.Y / 10), z.bounding_box().min.X))

    sueltas = _contar_sueltas(leido.lineas, siluetas, grupos, huelgo)
    return Particion(siluetas=siluetas, zonas=grupos, lineas_sueltas=sueltas)


def _contar_sueltas(lineas: list[Edge], siluetas: list[Face], zonas: list[list[Face]], huelgo: float) -> int:
    """Las líneas abiertas que no tocan el borde de ninguna zona (marcas, cotas, trazos que no llegan)."""
    bordes = [z.outer_wire() for g in zonas for z in g] + [s.outer_wire() for s in siluetas]
    sueltas = 0
    for linea in lineas:
        medio = linea @ 0.5
        if not any(b.distance_to(medio) <= huelgo * 2 for b in bordes):
            sueltas += 1
    return sueltas


def caras_de_trazos(trazos: list[str]) -> list[Face]:
    """
    Las caras planas (en XY, en mm) de un contorno, de izquierda a derecha: una
    por cada forma exterior.

    - Solo formas cerradas (un logo con relleno): cada una con sus agujeros (una
      «o» o una «B» traen el suyo). Un logo de varias formas (como «)(») devuelve
      varias caras.
    - Con líneas abiertas (un dibujo hecho con trazos): la silueta de las zonas
      que encierran las líneas, sin agujeros (ver `particion_de_trazos`).
    """
    leido = _leer_trazos(trazos)
    if leido.lineas:
        return particion_de_trazos(trazos).siluetas
    if not leido.cerrados:
        raise ContornoInvalido("El contorno no tiene formas cerradas.")
    return _caras_por_anidado(leido.cerrados)


def leer_contorno(texto: str) -> dict[str, Any]:
    """El JSON `{ancho_mm, alto_mm, trazos}` que manda la app, validado."""
    try:
        datos = json.loads(texto)
    except (TypeError, ValueError):
        raise ContornoInvalido("Los datos del contorno no son JSON válido.") from None
    if not isinstance(datos, dict):
        raise ContornoInvalido("Los datos del contorno deben ser un objeto.")
    trazos = datos.get("trazos")
    if not isinstance(trazos, list) or not trazos or not all(isinstance(t, str) and t.strip() for t in trazos):
        raise ContornoInvalido("El contorno no trae trazos.")
    for clave in ("ancho_mm", "alto_mm"):
        v = datos.get(clave)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v <= 0:
            raise ContornoInvalido(f"El contorno no trae un «{clave}» válido.")
    return {"ancho_mm": float(datos["ancho_mm"]), "alto_mm": float(datos["alto_mm"]), "trazos": list(trazos)}
