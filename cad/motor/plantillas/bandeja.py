"""
Plantilla «bandeja»: bandeja abierta de piezas planas pegadas a tope, con
compartimentos opcionales.

Las medidas `largo` (X), `ancho` (Y) y `alto` (Z) son exteriores: la base es la
plancha `largo × ancho` y el borde de las paredes queda a `alto`.

Convención de armado:
  - Base `largo × ancho`. Las paredes van **sobre** ella, retiradas `ceja` del
    borde (con ceja 0, al ras).
  - Frente y fondo ocupan todo el largo entre las cejas (`largo − 2·ceja`); los
    laterales van **entre** ellos.
  - Separadores (`divisiones_largo` a lo ancho, que parten el largo, y
    `divisiones_ancho` a lo largo, que parten el ancho), parejos, entre las
    paredes y sobre la base, de `alto_divisiones` (0 = a ras de las paredes).
    Donde se cruzan se encastran a media madera: los que parten el largo tienen
    la muesca abajo y los que parten el ancho, arriba, cada una de la mitad del
    alto y del ancho de un espesor.

Esquinas boleadas (`radio_esquinas`): solo las libres, las que no tienen nada
pegado encima ni al costado: las puntas de arriba del frente y del fondo, y las
de la base hasta lo que deja la ceja (`(2 + √2)·ceja`). Los laterales y los
separadores topan con otras piezas en sus puntas y quedan vivos.
"""

from __future__ import annotations

from pydantic import Field

from .base import Parametros, Pieza, Plantilla, cara_poligono, ubicar
from .formas import cara_rectangulo_boleada, radio_libre_con_ceja
from .registro import registrar

#: Compartimento más angosto que se admite, en mm.
COMPARTIMENTO_MIN = 15.0


class ParametrosBandeja(Parametros):
    largo: float = Field(300, title="Largo", description="Medida exterior de frente, en mm (eje X).", ge=40, le=2400)
    ancho: float = Field(200, title="Ancho", description="Medida exterior de fondo, en mm (eje Y).", ge=40, le=1200)
    alto: float = Field(50, title="Alto", description="Altura exterior, en mm (eje Z).", ge=10, le=600)
    espesor: float = Field(3, title="Espesor", description="Grosor de la plancha, en mm.", ge=1, le=20)
    divisiones_largo: int = Field(
        0,
        title="Divisiones a lo largo",
        description="Separadores que parten el largo en compartimentos iguales (0 = ninguno).",
        ge=0,
        le=20,
    )
    divisiones_ancho: int = Field(
        0,
        title="Divisiones a lo ancho",
        description="Separadores que parten el ancho en compartimentos iguales (0 = ninguno).",
        ge=0,
        le=20,
    )
    alto_divisiones: float = Field(
        0,
        title="Alto de los separadores",
        description="Alto de los separadores sobre la base, en mm (0 = a ras de las paredes).",
        ge=0,
        le=600,
    )
    ceja: float = Field(
        0,
        title="Ceja",
        description="Cuánto sobresale la base de las paredes, en mm. Permite bolear sus esquinas.",
        ge=0,
        le=50,
    )
    radio_esquinas: float = Field(
        0,
        title="Radio de las esquinas",
        description=(
            "Boleado de las esquinas libres, en mm (0 = vivas): las puntas de arriba del frente y del "
            "fondo, y la base hasta lo que deja la ceja."
        ),
        ge=0,
        le=600,
    )

    @property
    def alto_pared(self) -> float:
        return self.alto - self.espesor

    @property
    def alto_separador(self) -> float:
        return self.alto_divisiones or self.alto_pared

    @property
    def interior(self) -> tuple[float, float, float, float]:
        """(x0, y0, largo, ancho) del hueco entre las paredes."""
        c, e = self.ceja, self.espesor
        return (c + e, c + e, self.largo - 2 * (c + e), self.ancho - 2 * (c + e))

    def comprobar(self) -> list[tuple[str, str]]:
        e = self.espesor
        errores: list[tuple[str, str]] = []
        for campo in ("largo", "ancho"):
            if getattr(self, campo) - 2 * self.ceja < 5 * e:
                errores.append((campo, "No entra: aumente la medida o reduzca la ceja."))
        if self.alto < 3 * e:
            errores.append(("alto", f"Con este espesor el alto mínimo es {3 * e:g} mm."))
        if self.alto_divisiones > self.alto_pared:
            errores.append(("alto_divisiones", f"Los separadores no pasan del alto de las paredes ({self.alto_pared:g} mm)."))
        if 0 < self.alto_divisiones < 2 * e:
            errores.append(("alto_divisiones", f"Los separadores miden al menos {2 * e:g} mm de alto."))
        _, _, li, wi = self.interior
        for campo, n, largo in (("divisiones_largo", self.divisiones_largo, li), ("divisiones_ancho", self.divisiones_ancho, wi)):
            if n and (largo - n * e) / (n + 1) < COMPARTIMENTO_MIN:
                errores.append((campo, f"Demasiados separadores: los compartimentos quedarían de menos de {COMPARTIMENTO_MIN:g} mm."))
        return errores


def _posiciones(inicio: float, largo: float, n: int, e: float) -> list[float]:
    """Dónde empieza cada uno de `n` separadores de espesor `e` que parten `largo` en partes iguales."""
    hueco = (largo - n * e) / (n + 1)
    return [inicio + (k + 1) * hueco + k * e for k in range(n)]


def _separador(largo: float, alto: float, muescas: list[float], e: float, abajo: bool):
    """Rectángulo `largo × alto` con muescas de ancho `e` y medio alto, abajo o arriba, que empiezan en `muescas`."""
    if not muescas:
        return cara_poligono([(0, 0), (largo, 0), (largo, alto), (0, alto)])
    m = alto / 2
    if abajo:
        puntos = [(0, 0)]
        for u in muescas:
            puntos += [(u, 0), (u, m), (u + e, m), (u + e, 0)]
        puntos += [(largo, 0), (largo, alto), (0, alto)]
    else:
        puntos = [(0, 0), (largo, 0), (largo, alto)]
        for u in reversed(muescas):
            puntos += [(u + e, alto), (u + e, m), (u, m), (u, alto)]
        puntos += [(0, alto)]
    return cara_poligono(puntos)


def construir(p: ParametrosBandeja) -> list[Pieza]:
    L, W, e, c = p.largo, p.ancho, p.espesor, p.ceja
    x0, y0 = -L / 2, -W / 2  # del sistema con origen en la esquina al del conjunto centrado
    r = p.radio_esquinas
    rb = min(r, radio_libre_con_ceja(c))
    hw = p.alto_pared
    piezas = [
        Pieza("base", "Base", cara_rectangulo_boleada(L, W, (rb,) * 4), e, [ubicar((x0, y0, 0), (1, 0, 0), (0, 0, 1))]),
        Pieza(
            "frente",
            "Frente y fondo",
            cara_rectangulo_boleada(L - 2 * c, hw, (0, 0, r, r)),
            e,
            [
                ubicar((x0 + c, y0 + c + e, e), (1, 0, 0), (0, -1, 0)),
                ubicar((x0 + c, y0 + W - c, e), (1, 0, 0), (0, -1, 0)),
            ],
        ),
        Pieza(
            "lateral",
            "Lateral",
            cara_rectangulo_boleada(W - 2 * c - 2 * e, hw, (0, 0, 0, 0)),
            e,
            [
                ubicar((x0 + c, y0 + c + e, e), (0, 1, 0), (1, 0, 0)),
                ubicar((x0 + L - c - e, y0 + c + e, e), (0, 1, 0), (1, 0, 0)),
            ],
        ),
    ]

    ix, iy, li, wi = p.interior
    xs = _posiciones(ix, li, p.divisiones_largo, e)  # separadores a lo ancho (parten el largo)
    ys = _posiciones(iy, wi, p.divisiones_ancho, e)  # separadores a lo largo (parten el ancho)
    hs = p.alto_separador
    if xs:
        cara = _separador(wi, hs, [y - iy for y in ys], e, abajo=True)
        piezas.append(
            Pieza(
                "separador_ancho",
                "Separador a lo ancho",
                cara,
                e,
                [ubicar((x0 + x, y0 + iy, e), (0, 1, 0), (1, 0, 0)) for x in xs],
            )
        )
    if ys:
        cara = _separador(li, hs, [x - ix for x in xs], e, abajo=False)
        piezas.append(
            Pieza(
                "separador_largo",
                "Separador a lo largo",
                cara,
                e,
                [ubicar((x0 + ix, y0 + y + e, e), (1, 0, 0), (0, -1, 0)) for y in ys],
            )
        )
    return piezas


BANDEJA = registrar(
    Plantilla(
        codigo="bandeja",
        nombre="Bandeja",
        familia="bandejas",
        version=1,
        descripcion=(
            "Bandeja abierta de piezas planas pegadas a tope, con separadores encastrados a media madera "
            "para armar compartimentos, ceja y esquinas boleadas opcionales."
        ),
        modelo=ParametrosBandeja,
        construir=construir,
        dimensiones_esperadas=lambda p: (p.largo, p.ancho, p.alto),
    )
)
