"""
Plantilla «porta_afiche»: porta afiche de mesa, doblado de una sola plancha o
de dos piezas pegadas.

Las medidas `ancho` (X), `fondo` (Y) y `alto` (Z) son exteriores.

Construcción «doblada» (la de siempre en el taller): una funda en T de una sola
tira larga con tres dobleces. En el perfil (y, z), con el centro en y = 0:
  - Pata delantera acostada en la mesa, de y = −fondo/2 hacia atrás.
  - Doblez de 90° hacia arriba (radio interior = e) y el **frente**, vertical.
  - Doblez central de 180° arriba: su radio interior es `holgura`/2, así que
    entre el frente y el dorso queda una ranura de `holgura` mm para el afiche.
  - El **dorso**, igual al frente, y un doblez de 90° a la pata trasera, que
    llega hasta y = +fondo/2.
  - En un costado del frente, a media altura, una **media luna** para sacar las
    hojas con el dedo (solo en el frente).
El afiche entra por los costados, entre el frente y el dorso.

Construcción «cortada» (piezas planas pegadas a tope):
  - La base es la plancha completa `ancho × fondo`, acostada.
  - El panel mide `ancho × (alto − e)` y va de canto **sobre** la base:
      · base en «L»: al ras del borde trasero de la base.
      · base en «T»: centrado en el fondo de la base.
"""

from __future__ import annotations

from typing import Literal

from pydantic import Field

from .base import Parametros, Pieza, Plantilla, cara_rectangulo, ubicar
from .plegado import (
    DESCRIPCION_CONSTRUCCION,
    Doblez,
    inicio_de_tramo,
    media_luna,
    tira_plegada,
)
from .registro import registrar


class ParametrosPortaAfiche(Parametros):
    ancho: float = Field(210, title="Ancho", description="Ancho del porta afiche, en mm (eje X).", ge=30, le=2400)
    alto: float = Field(300, title="Alto", description="Altura exterior en mm, incluida la base o las patas.", ge=30, le=1200)
    fondo: float = Field(
        80, title="Fondo", description="Profundidad de la base (o de pata a pata), en mm (eje Y).", ge=10, le=1200
    )
    espesor: float = Field(3, title="Espesor", description="Grosor de la plancha, en mm.", ge=1, le=30)
    construccion: Literal["doblada", "cortada"] = Field(
        "doblada", title="Construcción", description=DESCRIPCION_CONSTRUCCION
    )
    holgura: float = Field(
        3,
        title="Holgura del afiche",
        description="Solo doblada: separación entre el frente y el dorso, donde entra el afiche, en mm.",
        ge=0.5,
        le=30,
    )
    diametro_media_luna: float = Field(
        30,
        title="Media luna",
        description="Solo doblada: diámetro de la media luna del frente para sacar las hojas, en mm (0 = sin media luna).",
        ge=0,
        le=200,
    )
    lado_media_luna: Literal["derecha", "izquierda"] = Field(
        "derecha", title="Lado de la media luna", description="Solo doblada: costado del frente (mirándolo de frente)."
    )
    tipo_base: Literal["L", "T"] = Field(
        "L",
        title="Tipo de base",
        description="Solo cortada. «L»: el panel va al borde trasero de la base. «T»: va al centro de la base.",
    )

    # --- doblada: geometría derivada en el perfil (y, z) ---

    @property
    def radio_pata(self) -> float:
        return self.espesor

    @property
    def y_frente(self) -> float:
        """Fibra media del frente (el dorso va en −y_frente)."""
        return -(self.holgura / 2 + self.espesor / 2)

    @property
    def z_centro(self) -> float:
        """Centro del doblez de arriba: su cara exterior toca z = alto."""
        return self.alto - self.holgura / 2 - self.espesor

    @property
    def largo_pata(self) -> float:
        """Tramo recto de cada pata (fibra media)."""
        return self.fondo / 2 + self.y_frente - (self.radio_pata + self.espesor / 2)

    @property
    def largo_cara(self) -> float:
        """Tramo recto del frente y del dorso (fibra media)."""
        return self.z_centro - (self.espesor / 2 + self.radio_pata + self.espesor / 2)

    def comprobar(self) -> list[tuple[str, str]]:
        e = self.espesor
        errores: list[tuple[str, str]] = []
        if self.construccion == "cortada":
            if self.fondo < 3 * e:
                errores.append(("fondo", f"Debe ser al menos 3 veces el espesor ({3 * e:g} mm)."))
            if self.alto < 3 * e:
                errores.append(("alto", f"Con este espesor el alto mínimo es {3 * e:g} mm."))
            return errores
        minimo_fondo = self.holgura + 5 * e
        if self.largo_pata < e:
            errores.append(("fondo", f"Con esta holgura y este espesor el fondo mínimo es {minimo_fondo:g} mm."))
        if self.largo_cara < 2 * e:
            errores.append(("alto", "Con esta holgura y este espesor el porta afiche queda demasiado bajo."))
        d = self.diametro_media_luna
        if d > 0 and self.largo_cara > 0:
            if d > self.largo_cara - 2 * e:
                errores.append(("diametro_media_luna", "La media luna no entra en el frente: achíquela."))
            if d / 2 > self.ancho / 2 - e:
                errores.append(("diametro_media_luna", "La media luna es más ancha que la mitad del porta afiche."))
        return errores


def _doblada(p: ParametrosPortaAfiche) -> list[Pieza]:
    A, e = p.ancho, p.espesor
    tramos = [p.largo_pata, p.largo_cara, p.largo_cara, p.largo_pata]
    dobleces = [Doblez(90, p.radio_pata), Doblez(-180, p.holgura / 2), Doblez(90, p.radio_pata)]
    recortes = []
    if p.diametro_media_luna > 0:
        s_frente = inicio_de_tramo(tramos, dobleces, e, 1)
        # Mirándolo de frente (desde −Y) la derecha es +X: u = ancho.
        u = A if p.lado_media_luna == "derecha" else 0.0
        recortes.append(media_luna(p.diametro_media_luna / 2, u, s_frente + p.largo_cara / 2))
    return [
        tira_plegada(
            "funda",
            "Funda doblada",
            ancho=A,
            tramos=tramos,
            dobleces=dobleces,
            espesor=e,
            x0=-A / 2,
            inicio=(-p.fondo / 2, e / 2),
            direccion=0,
            recortes=recortes,
        )
    ]


def _cortada(p: ParametrosPortaAfiche) -> list[Pieza]:
    A, H, F, e = p.ancho, p.alto, p.fondo, p.espesor
    x0, y0 = -A / 2, -F / 2
    # cara trasera del panel: el espesor crece hacia −Y desde ahí
    y_panel = y0 + F if p.tipo_base == "L" else y0 + (F + e) / 2
    return [
        Pieza("base", "Base", cara_rectangulo(A, F), e, [ubicar((x0, y0, 0), (1, 0, 0), (0, 0, 1))]),
        Pieza("panel", "Panel", cara_rectangulo(A, H - e), e, [ubicar((x0, y_panel, e), (1, 0, 0), (0, -1, 0))]),
    ]


def construir(p: ParametrosPortaAfiche) -> list[Pieza]:
    return _doblada(p) if p.construccion == "doblada" else _cortada(p)


PORTA_AFICHE = registrar(
    Plantilla(
        codigo="porta_afiche",
        nombre="Porta afiche",
        familia="porta_afiches",
        version=2,
        descripcion=(
            "Porta afiche de mesa. Doblado (por defecto): funda en T de una sola plancha con tres dobleces "
            "(pata, frente, doblez de arriba, dorso, pata), holgura para el afiche y media luna en el frente. "
            "Cortado: un panel vertical pegado sobre una base en L o en T."
        ),
        modelo=ParametrosPortaAfiche,
        construir=construir,
        dimensiones_esperadas=lambda p: (p.ancho, p.fondo, p.alto),
    )
)
