"""
Módulo público `diseno` para el código del diseño libre.

Es lo único (además de `build123d` y `math`) que el código del LLM puede
importar. Envuelve los tipos del marco de plantillas (`motor/plantillas/base.py`)
para que un diseño libre sea, igual que una plantilla, una lista de **piezas
planas** con sus ubicaciones, y no un sólido arbitrario.

Contrato:

    from diseno import pieza, rectangulo, poligono, circulo, ranura, con_agujeros, ubicar

    lado = pieza("lado", "Lado", rectangulo(100, 80), 3,
                 ubicaciones=[ubicar((0, 0, 0), (1, 0, 0), (0, 1, 0))])
    piezas = [lado]

    # Un logo guardado con el diseño (sacado de un PDF), por su nombre:
    from diseno import caras_de_contorno, medidas_de_contorno
    ancho, alto = medidas_de_contorno("hurley")
    frente = [pieza(f"frente_{i}", "Frente", c, 3) for i, c in enumerate(caras_de_contorno("hurley"), 1)]

Todo en mm. El contorno vive en XY (z = 0) y se extruye hacia +Z local por el
espesor; `ubicar(origen, dir_u, dir_normal)` lo coloca en el conjunto armado
(Z hacia arriba). `ubicar_vertical(origen, dir_u)` orienta la altura hacia +Z.
"""

from __future__ import annotations

import math as _math
from typing import Iterable as _Iterable, Sequence as _Sequence

from build123d import Edge as _Edge, Face as _Face, Location as _Location, Vector as _Vector, Wire as _Wire

from build123d import Part as _Part, Solid as _Solid

from motor.plantillas.contorno import caras_de_trazos as _caras_de_trazos
from motor.plantillas.base import (
    Pieza,
    cara_poligono as _cara_poligono,
    con_agujeros as _con_agujeros,
    orientar as _orientar,
    ubicar as _ubicar,
)
from motor.plantillas.formas import cara_poligono_boleada as _cara_poligono_boleada

__all__ = [
    "Pieza",
    "pieza",
    "accesorio",
    "rectangulo",
    "rectangulo_redondeado",
    "poligono",
    "circulo",
    "ranura",
    "agujero_circular",
    "agujero_rectangular",
    "con_agujeros",
    "ubicar",
    "ubicar_vertical",
    "linea",
    "caras_de_contorno",
    "medidas_de_contorno",
]


# Instancias compradas del diseño en curso, en coordenadas de armado.
_ACCESORIOS: list[tuple[str, str, _Part | _Solid]] = []


def accesorio(codigo: str, nombre: str, solido: _Part | _Solid) -> None:
    """Añade al visor una unidad del catálogo con su geometría aproximada, ya ubicada."""
    if not isinstance(codigo, str) or not codigo.strip() or len(codigo) > 128:
        raise ValueError("El accesorio necesita su código de catálogo.")
    if not isinstance(nombre, str) or not nombre.strip() or len(nombre) > 512:
        raise ValueError("El accesorio necesita su nombre de catálogo.")
    if not isinstance(solido, (_Part, _Solid)) or not solido.solids():
        raise ValueError("El accesorio necesita un sólido 3D ubicado en el conjunto.")
    if len(_ACCESORIOS) >= 500:
        raise ValueError("El diseño admite hasta 500 unidades de accesorios.")
    _ACCESORIOS.append((codigo.strip(), nombre.strip(), solido))


def pieza(
    id: str,
    nombre: str,
    contorno: _Face,
    espesor: float,
    ubicaciones: _Sequence[_Location] | None = None,
    grabado: _Sequence[_Edge] | None = None,
) -> Pieza:
    """Una pieza plana: contorno (cara en XY), espesor en mm, ubicaciones y trazos de grabado."""
    contorno = _a_cara(contorno)
    return Pieza(
        id=str(id),
        nombre=str(nombre),
        contorno=contorno,
        espesor_mm=float(espesor),
        ubicaciones=list(ubicaciones) if ubicaciones else [_Location()],
        grabado=list(grabado or []),
    )


def _a_cara(contorno) -> _Face:
    """
    Acepta una `Face` o lo que build123d suele devolver para un 2D (un `Sketch`
    como `RectangleRounded`, `Compound`...) siempre que tenga UNA sola cara plana.
    """
    if isinstance(contorno, _Face):
        return contorno
    caras = getattr(contorno, "faces", None)
    if callable(caras):
        lista = list(caras())
        if len(lista) == 1 and isinstance(lista[0], _Face):
            return lista[0]
        if len(lista) > 1:
            raise TypeError(
                f"El contorno tiene {len(lista)} caras sueltas: una pieza es UNA cara plana. "
                "Únelas (`a + b`) o haz una pieza por cada una."
            )
    raise TypeError(
        f"El contorno de una pieza debe ser una cara plana en XY (Face o Sketch 2D), no {type(contorno).__name__}."
    )


def rectangulo(ancho: float, alto: float, x: float = 0, y: float = 0) -> _Face:
    """Rectángulo con la esquina inferior izquierda en (x, y)."""
    return _cara_poligono([(x, y), (x + ancho, y), (x + ancho, y + alto), (x, y + alto)])


_ESQUINAS_RECTANGULO = (
    "inferior_izquierda",
    "inferior_derecha",
    "superior_derecha",
    "superior_izquierda",
)


def rectangulo_redondeado(
    ancho: float,
    alto: float,
    radio: float,
    esquinas: _Sequence[str],
    x: float = 0,
    y: float = 0,
) -> _Face:
    """Rectángulo con origen inferior izquierdo y arcos convexos en las esquinas elegidas del XY local.

    El radio puede llegar hasta la mitad del lado menor. Las esquinas se nombran
    `inferior_izquierda`, `inferior_derecha`, `superior_derecha` y `superior_izquierda`.
    """
    if not all(_math.isfinite(v) for v in (ancho, alto, radio, x, y)) or min(ancho, alto) <= 0:
        raise ValueError("El ancho y el alto deben ser positivos y todas las medidas deben ser finitas.")
    if not 0 <= radio <= min(ancho, alto) / 2:
        raise ValueError("El radio debe estar entre cero y la mitad del lado menor.")

    elegidas = set(esquinas)
    if elegidas.difference(_ESQUINAS_RECTANGULO):
        raise ValueError(f"Las esquinas deben elegirse entre {', '.join(_ESQUINAS_RECTANGULO)}.")

    vertices = [(x, y), (x + ancho, y), (x + ancho, y + alto), (x, y + alto)]
    radios = [radio if esquina in elegidas else 0.0 for esquina in _ESQUINAS_RECTANGULO]
    return _cara_poligono_boleada(vertices, radios)


def poligono(puntos: _Sequence[tuple[float, float]]) -> _Face:
    """Cara a partir de los vértices de un polígono cerrado."""
    return _cara_poligono(puntos)


def circulo(radio: float, cx: float = 0, cy: float = 0) -> _Face:
    """Disco de radio `radio` centrado en (cx, cy)."""
    borde = _Wire([_Edge.make_circle(radio).moved(_Location((cx, cy, 0)))])
    return _orientar(_Face(borde))


def agujero_rectangular(x: float, y: float, ancho: float, alto: float) -> _Wire:
    """Contorno interior rectangular (para ranuras de encastre)."""
    pts = [(x, y), (x + ancho, y), (x + ancho, y + alto), (x, y + alto)]
    return _Wire.make_polygon([_Vector(a, b, 0) for a, b in pts], close=True)


def ranura(x: float, y: float, ancho: float, alto: float) -> _Wire:
    """Alias de `agujero_rectangular`: ranura de encastre con esquina en (x, y)."""
    return agujero_rectangular(x, y, ancho, alto)


def agujero_circular(radio: float, cx: float, cy: float) -> _Wire:
    """Contorno interior circular."""
    return _Wire([_Edge.make_circle(radio).moved(_Location((cx, cy, 0)))])


def con_agujeros(cara: _Face, agujeros: _Iterable[_Wire]) -> _Face:
    """La misma cara con contornos interiores (agujeros o ranuras)."""
    return _con_agujeros(cara, list(agujeros))


def ubicar(origen: _Sequence[float], dir_u: _Sequence[float], dir_normal: _Sequence[float]) -> _Location:
    """
    Coloca una pieza: su origen local va a `origen`, su eje X local apunta a
    `dir_u` y su espesor crece hacia `dir_normal`. El eje Y local queda en
    `dir_normal × dir_u`.
    """
    return _ubicar(origen, dir_u, dir_normal)


def ubicar_vertical(origen: _Sequence[float], dir_u: _Sequence[float]) -> _Location:
    """Coloca el ancho local en una dirección horizontal y la altura local hacia +Z."""
    x, y, z = dir_u
    longitud = _math.hypot(x, y)
    if z != 0 or longitud == 0 or not _math.isfinite(longitud):
        raise ValueError("La dirección del ancho debe ser un vector horizontal no nulo (x, y, 0).")
    ux, uy = x / longitud, y / longitud
    return _ubicar(origen, (ux, uy, 0), (uy, -ux, 0))


def linea(x0: float, y0: float, x1: float, y1: float) -> _Edge:
    """Trazo recto de grabado, en coordenadas del contorno."""
    return _Edge.make_line(_Vector(x0, y0, 0), _Vector(x1, y1, 0))


# `math` queda accesible como `diseno.pi` por comodidad.
pi = _math.pi


# ---------------------------------------------------------------------------
# Contornos vectoriales (logos) guardados con el diseño
# ---------------------------------------------------------------------------

#: nombre → {ancho_mm, alto_mm, trazos}. Los pone el proceso hijo antes de ejecutar el código.
_CONTORNOS: dict[str, dict] = {}


def _fijar_contornos(contornos: dict) -> None:
    """Deja disponibles los contornos del diseño (lo llama el proceso hijo, no el código del usuario)."""
    _CONTORNOS.clear()
    _CONTORNOS.update(contornos or {})


def _contorno(nombre: str) -> dict:
    try:
        return _CONTORNOS[nombre]
    except KeyError:
        disponibles = ", ".join(sorted(_CONTORNOS)) or "ninguno"
        raise ValueError(f"No hay un contorno llamado «{nombre}». Contornos disponibles: {disponibles}.") from None


def medidas_de_contorno(nombre: str) -> tuple[float, float]:
    """(ancho, alto) en mm del contorno guardado `nombre`: ya vienen a la medida pedida al extraerlo."""
    c = _contorno(nombre)
    return float(c["ancho_mm"]), float(c["alto_mm"])


def caras_de_contorno(nombre: str) -> list[_Face]:
    """
    Las caras planas (en XY, en mm) de un logo guardado con el diseño, de izquierda
    a derecha: una por cada forma exterior, con sus agujeros (una «o» o una «B»
    traen el suyo). Un logo de varias formas (como «)(») devuelve varias caras:
    haz una pieza con cada una. Las curvas son las del dibujo original.
    """
    return _caras_de_trazos(_contorno(nombre)["trazos"])
