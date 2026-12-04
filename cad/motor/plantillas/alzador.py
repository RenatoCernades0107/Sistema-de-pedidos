"""
Plantilla «alzador»: un puente en U invertida (tapa y dos patas).

Las medidas `largo` (X), `ancho` (Y) y `alto` (Z) son exteriores.

Construcción «doblada» (por defecto): una sola lámina `ancho × largo plano` con
dos dobleces de 90°: pata → tapa → pata. Las patas quedan en los extremos del
largo (el retiro de las patas solo aplica a la cortada).

Construcción «cortada» (cantos pegados a tope):
  - La tapa es la plancha completa `largo × ancho` y va **encima** de las patas.
  - Las dos patas miden `ancho × (alto − e)` y van de canto, paralelas al
    ancho, a `retiro_patas` mm de cada extremo del largo (0 = al ras).
"""

from __future__ import annotations

from typing import Literal

from build123d import Location
from pydantic import Field

from .base import Parametros, Pieza, Plantilla, cara_rectangulo, ubicar
from .plegado import DESCRIPCION_CONSTRUCCION, Doblez, tira_plegada
from .registro import registrar


class ParametrosAlzador(Parametros):
    largo: float = Field(250, title="Largo", description="Medida exterior de frente, en mm (eje X).", ge=30, le=2400)
    ancho: float = Field(120, title="Ancho", description="Medida exterior de fondo, en mm (eje Y).", ge=20, le=1200)
    alto: float = Field(80, title="Alto", description="Altura exterior en mm, incluida la tapa.", ge=10, le=1200)
    espesor: float = Field(4, title="Espesor", description="Grosor de la plancha, en mm.", ge=1, le=30)
    retiro_patas: float = Field(
        0,
        title="Retiro de las patas",
        description="Solo cortada: distancia de cada pata al extremo de la tapa, en mm. Con 0 quedan al ras.",
        ge=0,
        le=1000,
    )
    construccion: Literal["doblada", "cortada"] = Field(
        "doblada", title="Construcción", description=DESCRIPCION_CONSTRUCCION
    )

    @property
    def radio(self) -> float:
        return self.espesor

    def comprobar(self) -> list[tuple[str, str]]:
        e = self.espesor
        errores: list[tuple[str, str]] = []
        if self.alto < 3 * e:
            errores.append(("alto", f"Con este espesor el alto mínimo es {3 * e:g} mm."))
        if self.ancho < 2 * e:
            errores.append(("ancho", f"Debe ser al menos 2 veces el espesor ({2 * e:g} mm)."))
        if self.construccion == "doblada":
            if self.alto < 4 * e:
                errores.append(("alto", f"Doblado, el alto mínimo es {4 * e:g} mm."))
            if self.largo < 6 * e:
                errores.append(("largo", f"Doblado, el largo mínimo es {6 * e:g} mm."))
            return errores
        libre = self.largo - 2 * (self.retiro_patas + e)
        if libre < 2 * e:
            errores.append(
                ("retiro_patas", "Las patas quedan demasiado juntas: reduzca el retiro o aumente el largo.")
            )
        return errores


def _doblada(p: ParametrosAlzador) -> list[Pieza]:
    L, W, H, e = p.largo, p.ancho, p.alto, p.espesor
    R = p.radio + e / 2
    pata, tapa = H - R - e / 2, L - e - 2 * R
    # Se dobla en el perfil (y, z) de la tira y se gira 90° para que las patas
    # queden en los extremos del largo (X): la y local pasa a X y la x local a −Y.
    return [
        tira_plegada(
            "lamina",
            "Lámina doblada",
            ancho=W,
            tramos=[pata, tapa, pata],
            dobleces=[Doblez(-90, p.radio), Doblez(-90, p.radio)],
            espesor=e,
            x0=-W / 2,
            inicio=(-L / 2 + e / 2, 0),
            direccion=90,
            ubicacion=Location((0, 0, 0), (0, 0, 1), -90),
        )
    ]


def construir(p: ParametrosAlzador) -> list[Pieza]:
    if p.construccion == "doblada":
        return _doblada(p)
    L, W, H, e, r = p.largo, p.ancho, p.alto, p.espesor, p.retiro_patas
    x0, y0 = -L / 2, -W / 2
    return [
        Pieza("tapa", "Tapa", cara_rectangulo(L, W), e, [ubicar((x0, y0, H - e), (1, 0, 0), (0, 0, 1))]),
        Pieza(
            "pata",
            "Pata",
            cara_rectangulo(W, H - e),
            e,
            [
                ubicar((x0 + r, y0, 0), (0, 1, 0), (1, 0, 0)),
                ubicar((x0 + L - r - e, y0, 0), (0, 1, 0), (1, 0, 0)),
            ],
        ),
    ]


ALZADOR = registrar(
    Plantilla(
        codigo="alzador",
        nombre="Alzador",
        familia="alzadores",
        version=2,
        descripcion=(
            "Alzador en U invertida: una tapa sobre dos patas. Doblado (por defecto): una sola lámina con dos "
            "dobleces. Cortado: tres piezas planas pegadas, con las patas al ras o retiradas."
        ),
        modelo=ParametrosAlzador,
        construir=construir,
        dimensiones_esperadas=lambda p: (p.largo, p.ancho, p.alto),
    )
)
