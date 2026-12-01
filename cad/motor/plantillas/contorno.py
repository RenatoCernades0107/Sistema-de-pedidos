"""
Contornos vectoriales (logos) sacados de un PDF: de los trazos SVG a caras planas.

Un contorno es `{ancho_mm, alto_mm, trazos}`: cada trazo es un `d` de SVG con
`M`, `L`, `C` y `Z`, en milímetros, con el origen abajo a la izquierda y la Y
hacia arriba (lo arma `lib/pdf-vector.ts` en la app). Lo usan la plantilla
«logo» y el sandbox del diseño libre (`sandbox/diseno.py`).
"""

from __future__ import annotations

import json
import math
import re
from typing import Any

from build123d import Edge, Face, Vector, Wire

from .base import con_agujeros, orientar

#: Muestras por trazo para decidir qué trazo está dentro de cuál.
MUESTRAS = 48
_TOL = 1e-6
_FICHA = re.compile(r"[MLCZ]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")


class ContornoInvalido(ValueError):
    """Los datos del contorno no tienen la forma esperada o no dan formas cerradas."""


def aristas_de_trazo(d: str) -> list[Edge]:
    """Las aristas de un trazo `d` de SVG con `M`, `L`, `C` y `Z` (en mm)."""
    fichas = _FICHA.findall(d)
    aristas: list[Edge] = []
    i = 0
    inicio = actual = None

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

    while i < len(fichas):
        ficha = fichas[i]
        i += 1
        if ficha == "M":
            x, y = numeros(2)
            inicio = actual = (x, y)
        elif actual is None:
            raise ContornoInvalido("Un trazo del contorno no empieza con M.")
        elif ficha == "L":
            x, y = numeros(2)
            unir((x, y))
        elif ficha == "C":
            x1, y1, x2, y2, x, y = numeros(6)
            aristas.append(Edge.make_bezier(Vector(*actual, 0), Vector(x1, y1, 0), Vector(x2, y2, 0), Vector(x, y, 0)))
            actual = (x, y)
        elif ficha == "Z":
            unir(inicio)
        else:
            raise ContornoInvalido(f"Un trazo del contorno trae «{ficha}» donde se esperaba una orden.")
    return aristas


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


def caras_de_trazos(trazos: list[str]) -> list[Face]:
    """
    Las caras planas (en XY, en mm) de un contorno, de izquierda a derecha: una
    por cada forma exterior, con sus agujeros (una «o» o una «B» traen el suyo).
    Un logo de varias formas (como «)(») devuelve varias caras.
    """
    cerrados: list[Wire] = []
    for d in trazos:
        aristas = aristas_de_trazo(d)
        if aristas:
            cerrados.append(Wire(aristas))
    if not cerrados:
        raise ContornoInvalido("El contorno no tiene formas cerradas.")

    poligonos = [_poligono_de(a) for a in cerrados]
    areas = [_area_poligono(p) for p in poligonos]
    # Quién contiene a quién: la profundidad par es una forma exterior, la impar un agujero.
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
        cara = orientar(Face(cerrados[i]))
        caras.append(con_agujeros(cara, agujeros[i]) if agujeros.get(i) else cara)
    return caras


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
