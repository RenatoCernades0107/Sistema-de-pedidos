"""
Plantilla «anfora_hexagonal»: ánfora de sección hexagonal regular con ranura en
la tapa; de mesa o con parantes (de pie).

Medidas exteriores: `ancho` es la distancia entre caras (eje Y, con una cara
al frente) y el largo (X) sale solo: la distancia entre puntas, `ancho / cos 30°`.
`alto` es el total, parantes incluidos.

Convención de armado (cantos pegados a tope):
  - Base: hexágono completo. Encima, seis paredes rectangulares con la cara de
    afuera sobre los lados del hexágono. Cada pared mide el lado del hexágono
    **interior** (apotema `ancho/2 − e`): las paredes vecinas se tocan solo en
    la arista de adentro y en cada punta queda afuera una muesca en V que se
    rellena con pegamento (o se lija a 30° en el taller).
  - Tapa: hexágono completo apoyado sobre las paredes, con la ranura centrada.
  - Con parantes: el cuerpo se levanta `alto_parantes` sobre tres parantes
    (tablas de `ancho_parante`, al ras de las caras delantera y traseras
    alternas) que apoyan en un pie hexagonal igual a la base.

Esquinas boleadas (`radio_esquinas`): solo las libres. La tapa y el pie no
tienen nada encima en sus puntas: se bolean con el radio pedido. La base tiene
las paredes encima: su punta se bolea como mucho un espesor, lo que deja libre
la muesca en V (con más, el arco cortaría la esquina de las paredes).
"""

from __future__ import annotations

import math

from pydantic import Field

from .base import Parametros, Pieza, Plantilla, cara_rectangulo, con_agujeros, ubicar
from .formas import cara_poligono_boleada, ranura
from .registro import registrar

COS30 = math.cos(math.radians(30))
#: Ángulos (grados) de las normales de las seis caras; la de 270° es el frente.
CARAS = (30, 90, 150, 210, 270, 330)
#: Las caras que llevan parante: el frente y las dos traseras alternas.
CARAS_PARANTE = (270, 30, 150)


class ParametrosAnforaHexagonal(Parametros):
    ancho: float = Field(
        250, title="Ancho", description="Distancia exterior entre caras opuestas, en mm (eje Y).", ge=80, le=1200
    )
    alto: float = Field(
        300,
        title="Alto",
        description="Altura exterior total en mm, con la tapa y, si los lleva, los parantes.",
        ge=60,
        le=2000,
    )
    espesor: float = Field(3, title="Espesor", description="Grosor de la plancha, en mm.", ge=2, le=10)
    largo_ranura: float = Field(
        100, title="Largo de la ranura", description="Largo de la ranura de la tapa, en mm (eje X).", ge=10, le=1000
    )
    ancho_ranura: float = Field(
        10, title="Ancho de la ranura", description="Ancho de la ranura de la tapa, en mm.", ge=3, le=100
    )
    con_parantes: bool = Field(
        False, title="Con parantes", description="Ánfora de pie: el cuerpo va sobre tres parantes y un pie."
    )
    alto_parantes: float = Field(
        600, title="Alto de los parantes", description="Alto de los parantes, en mm.", ge=50, le=1500
    )
    ancho_parante: float = Field(
        60, title="Ancho del parante", description="Ancho de cada parante, en mm.", ge=20, le=400
    )
    radio_esquinas: float = Field(
        0,
        title="Radio de las esquinas",
        description=(
            "Boleado de las puntas libres, en mm (0 = vivas): tapa y pie con este radio; la base, "
            "como mucho un espesor."
        ),
        ge=0,
        le=300,
    )

    @property
    def apotema(self) -> float:
        return self.ancho / 2

    @property
    def radio(self) -> float:
        """Distancia del centro a las puntas."""
        return self.apotema / COS30

    @property
    def largo_real(self) -> float:
        """
        Distancia entre puntas tal como queda: la base es la que más sale y su
        boleado (radio rb) acorta cada punta `rb / sen 60° − rb`.
        """
        rb = min(self.radio_esquinas, self.espesor)
        return 2 * (self.radio - rb * (1 / COS30 - 1))

    @property
    def apotema_interior(self) -> float:
        return self.apotema - self.espesor

    @property
    def lado_interior(self) -> float:
        return 2 * self.apotema_interior * math.tan(math.radians(30))

    @property
    def cota_cuerpo(self) -> float:
        """Altura (z) a la que apoya la base del cuerpo."""
        return self.espesor + self.alto_parantes if self.con_parantes else 0.0

    @property
    def alto_cuerpo(self) -> float:
        return self.alto - self.cota_cuerpo

    def comprobar(self) -> list[tuple[str, str]]:
        e = self.espesor
        errores: list[tuple[str, str]] = []
        if self.ancho < 20 * e:
            errores.append(("ancho", f"Debe ser al menos 20 veces el espesor ({20 * e:g} mm)."))
        if self.alto_cuerpo < 8 * e or self.alto_cuerpo < 60:
            campo = "alto_parantes" if self.con_parantes else "alto"
            errores.append((campo, f"El cuerpo del ánfora queda muy bajo: mida al menos {max(8 * e, 60):g} mm."))
        # la ranura deja al menos 2e de material hasta las paredes
        libre = self.apotema_interior - 2 * e
        if math.hypot(self.largo_ranura / 2, self.ancho_ranura / 2) > libre:
            errores.append(("largo_ranura", "La ranura no entra en la tapa."))
        if self.ancho_ranura > self.largo_ranura:
            errores.append(("ancho_ranura", "El ancho de la ranura no puede pasar de su largo."))
        if self.con_parantes and self.ancho_parante > self.lado_interior:
            errores.append(("ancho_parante", f"El parante no pasa del lado del hexágono ({self.lado_interior:.0f} mm)."))
        return errores


def _hexagono(p: ParametrosAnforaHexagonal) -> list[tuple[float, float]]:
    """Las seis puntas del hexágono exterior, centrado en el origen, con una punta en +X."""
    R = p.radio
    return [(R * math.cos(math.radians(a)), R * math.sin(math.radians(a))) for a in range(0, 360, 60)]


def _tabla_en_cara(p: ParametrosAnforaHexagonal, phi: float, ancho: float, z: float):
    """Ubicación de una tabla de `ancho` centrada en la cara de normal `phi`, con la cara de afuera al ras."""
    n = (math.cos(math.radians(phi)), math.sin(math.radians(phi)), 0.0)
    t = (-n[1], n[0], 0.0)
    a = p.apotema_interior
    origen = (a * n[0] - ancho / 2 * t[0], a * n[1] - ancho / 2 * t[1], z)
    return ubicar(origen, t, n)


def construir(p: ParametrosAnforaHexagonal) -> list[Pieza]:
    e, r = p.espesor, p.radio_esquinas
    hexagono = _hexagono(p)
    z0 = p.cota_cuerpo
    cota_tapa = p.alto - e
    plano = (1, 0, 0), (0, 0, 1)

    tapa = con_agujeros(cara_poligono_boleada(hexagono, [r] * 6), [ranura(0, 0, p.largo_ranura, p.ancho_ranura)])
    piezas = [
        Pieza("base", "Base", cara_poligono_boleada(hexagono, [min(r, e)] * 6), e, [ubicar((0, 0, z0), *plano)]),
        Pieza(
            "pared",
            "Pared",
            cara_rectangulo(p.lado_interior, cota_tapa - z0 - e),
            e,
            [_tabla_en_cara(p, phi, p.lado_interior, z0 + e) for phi in CARAS],
        ),
        Pieza("tapa", "Tapa con ranura", tapa, e, [ubicar((0, 0, cota_tapa), *plano)]),
    ]
    if p.con_parantes:
        piezas += [
            Pieza(
                "parante",
                "Parante",
                cara_rectangulo(p.ancho_parante, p.alto_parantes),
                e,
                [_tabla_en_cara(p, phi, p.ancho_parante, e) for phi in CARAS_PARANTE],
            ),
            Pieza("pie", "Pie", cara_poligono_boleada(hexagono, [r] * 6), e, [ubicar((0, 0, 0), *plano)]),
        ]
    return piezas


ANFORA_HEXAGONAL = registrar(
    Plantilla(
        codigo="anfora_hexagonal",
        nombre="Ánfora hexagonal",
        familia="anforas",
        version=1,
        descripcion=(
            "Ánfora de sección hexagonal de piezas planas pegadas, con ranura en la tapa; de mesa o de pie "
            "sobre tres parantes y un pie. Esquinas boleadas opcionales."
        ),
        modelo=ParametrosAnforaHexagonal,
        construir=construir,
        dimensiones_esperadas=lambda p: (p.largo_real, p.ancho, p.alto),
    )
)
