"""
Plantilla «tareco»: porta nombre de escritorio en V invertida (doble cara).

Construcción «doblada» (por defecto): una sola lámina doblada en caliente en
forma de tienda de campaña. Las dos caras se unen en un doblez en el vértice;
con base, cada cara termina en una pestaña acostada en la mesa (tres dobleces).
El largo de las caras se ajusta para que el conjunto mida `alto`; el fondo sale
del ángulo.

Construcción «cortada»: lo de abajo.

SUPUESTO: el catálogo (`supabase/migrations/20261113000200_terminados_datos.sql`)
describe el tareco como «porta nombre en V (doble cara)» para carga de papel o
impreso, de 21–30 cm de largo × 10 cm de alto en acrílico de 2 mm, y como
«tareco en V con base y frente» (geometría `lamina_plegada`). El producto real
es una lámina doblada en caliente en forma de tienda de campaña con un nombre a
cada lado. Aquí se arma el **equivalente de piezas planas pegadas**: dos
paneles inclinados (las dos caras) apoyados en dos laterales triangulares, con
base opcional. Se avisa con `sin_plegado`.

`largo` (X) y `alto` (Z) son exteriores; el fondo (Y) sale del ángulo y se
informa en `dimensiones_esperadas`.

Convención de armado, en el perfil (y, z) con el centro en y = 0 y θ = `angulo`
sobre la horizontal:
  - Laterales: triángulos isósceles de canto en x ∈ [0, e] y [largo − e, largo],
    con la base en zb (e si hay base, 0 si no), media base b = hs / tan θ y
    vértice en (0, zb + hs), donde hs = alto − e·cos θ − zb.
  - Cada panel (`largo × hs / sin θ`) apoya su cara interior en un canto
    inclinado de los laterales; las dos caras se tocan en la arista del vértice.
  - Base opcional: plancha `largo × fondo` bajo todo, con fondo = 2b + 2e·sin θ.
"""

from __future__ import annotations

import math
from typing import Literal

from pydantic import Field

from .base import Parametros, Pieza, Plantilla, cara_poligono, cara_rectangulo, ubicar
from .plegado import (
    DESCRIPCION_CONSTRUCCION,
    Doblez,
    Perfil,
    ajustar_alto,
    tira_plegada,
)
from .registro import registrar


class ParametrosTareco(Parametros):
    largo: float = Field(210, title="Largo", description="Medida exterior de frente, en mm (eje X).", ge=40, le=1200)
    alto: float = Field(100, title="Alto", description="Altura exterior total, en mm (eje Z).", ge=20, le=600)
    angulo: float = Field(
        65, title="Ángulo", description="Inclinación de cada cara sobre la horizontal, en grados.", ge=40, le=85
    )
    espesor: float = Field(2, title="Espesor", description="Grosor de la plancha, en mm.", ge=1, le=10)
    con_base: bool = Field(
        False, title="Con base", description="Cortada: plancha de apoyo. Doblada: una pestaña de apoyo en cada cara."
    )
    construccion: Literal["doblada", "cortada"] = Field(
        "doblada", title="Construcción", description=DESCRIPCION_CONSTRUCCION
    )
    largo_pestana: float = Field(
        15, title="Largo de la pestaña", description="Solo doblada con base: pestaña de apoyo de cada cara, en mm.", ge=3, le=200
    )
    con_canal: bool = Field(
        False,
        title="Con canal",
        description=(
            "Solo doblada: al pie de cada cara, dos dobleces hacia adentro (repisa y ceja) que forman un "
            "canal en U donde la hoja de adentro apoya y queda quieta. Reemplaza a la base."
        ),
    )
    ancho_canal: float = Field(
        8, title="Ancho del canal", description="Repisa del canal: lo que entra hacia adentro, en mm.", ge=3, le=50
    )
    alto_ceja: float = Field(
        10, title="Alto de la ceja", description="Ceja del canal: lo que sube por dentro, en mm.", ge=3, le=80
    )

    def perfil_doblado(self) -> Perfil:
        e, t = self.espesor, self.angulo
        if self.con_canal:
            # Desde la punta de la ceja delantera: baja, repisa hacia la cara, sube la cara, vértice,
            # baja la otra cara, repisa hacia adentro y sube la ceja trasera. Todo gira a la derecha.
            c, r = self.ancho_canal, self.alto_ceja
            dobleces = [Doblez(-90, e), Doblez(-(180 - t), e), Doblez(-2 * t, e), Doblez(-(180 - t), e), Doblez(-90, e)]
            return ajustar_alto(lambda L: [r, c, L, L, c, r], dobleces, e, -90, self.alto)
        if self.con_base:
            dobleces = [Doblez(t, e), Doblez(-2 * t, e), Doblez(t, e)]
            return ajustar_alto(lambda L: [self.largo_pestana, L, L, self.largo_pestana], dobleces, e, 0, self.alto)
        return ajustar_alto(lambda L: [L, L], [Doblez(-2 * t, e)], e, t, self.alto)

    @property
    def fondo_total(self) -> float:
        return self.perfil_doblado().fondo if self.construccion == "doblada" else self.fondo

    @property
    def seno(self) -> float:
        return math.sin(math.radians(self.angulo))

    @property
    def coseno(self) -> float:
        return math.cos(math.radians(self.angulo))

    @property
    def zb(self) -> float:
        return self.espesor if self.con_base else 0.0

    @property
    def alto_lateral(self) -> float:
        return self.alto - self.espesor * self.coseno - self.zb

    @property
    def media_base(self) -> float:
        return self.alto_lateral * self.coseno / self.seno

    @property
    def fondo(self) -> float:
        return 2 * self.media_base + 2 * self.espesor * self.seno

    def comprobar(self) -> list[tuple[str, str]]:
        e = self.espesor
        errores: list[tuple[str, str]] = []
        if self.con_canal and self.construccion != "doblada":
            errores.append(("con_canal", "El canal se dobla: elija la construcción «doblada»."))
        if self.con_canal and self.con_base:
            errores.append(("con_base", "Con canal no lleva base: la repisa del canal apoya en la mesa."))
        if errores:
            return errores
        if self.construccion == "doblada":
            try:
                corto = self.perfil_doblado().largo < 3 * e
            except ValueError:
                corto = True
            if corto:
                errores.append(("alto", "Con este espesor y ángulo el tareco doblado queda demasiado bajo: aumente el alto."))
            elif self.con_canal:
                perfil = self.perfil_doblado()
                # Las dos cejas no se tocan: queda luz entre ellas para meter la hoja.
                if perfil.fondo - 2 * (self.ancho_canal + 3 * e) < 2 * e:
                    errores.append(("ancho_canal", "Los canales se chocan por dentro: achique el canal o baje el ángulo."))
                if self.alto_ceja > 0.6 * perfil.largo:
                    errores.append(("alto_ceja", "La ceja es demasiado alta para la cara."))
            if self.largo < 5 * e:
                errores.append(("largo", f"Debe ser al menos 5 veces el espesor ({5 * e:g} mm)."))
            return errores
        if self.alto_lateral < 5 * e:
            errores.append(("alto", f"Con este espesor el alto mínimo es de unos {6 * e + self.zb:g} mm."))
        if self.media_base < 2 * e:
            errores.append(("angulo", "Con este ángulo el tareco queda demasiado angosto: bájelo."))
        if self.largo < 5 * e:
            errores.append(("largo", f"Debe ser al menos 5 veces el espesor ({5 * e:g} mm)."))
        return errores


def _doblada(p: ParametrosTareco) -> list[Pieza]:
    perfil = p.perfil_doblado()
    return [
        tira_plegada(
            "lamina",
            "Lámina doblada",
            ancho=p.largo,
            tramos=perfil.tramos,
            dobleces=perfil.dobleces,
            espesor=p.espesor,
            x0=-p.largo / 2,
            inicio=perfil.inicio,
            direccion=perfil.direccion,
        )
    ]


def construir(p: ParametrosTareco) -> list[Pieza]:
    if p.construccion == "doblada":
        return _doblada(p)
    L, e, s, c = p.largo, p.espesor, p.seno, p.coseno
    hs, b, zb, F = p.alto_lateral, p.media_base, p.zb, p.fondo
    x0 = -L / 2
    lp = hs / s
    piezas = [
        Pieza(
            "lateral",
            "Lateral triangular",
            cara_poligono([(0, 0), (2 * b, 0), (b, hs)]),
            e,
            [ubicar((x0, -b, zb), (0, 1, 0), (1, 0, 0)), ubicar((x0 + L - e, -b, zb), (0, 1, 0), (1, 0, 0))],
        ),
        Pieza(
            "cara",
            "Cara inclinada",
            cara_rectangulo(L, lp),
            e,
            [
                ubicar((x0, -b, zb), (1, 0, 0), (0, -s, c)),  # cara delantera
                ubicar((-x0, b, zb), (-1, 0, 0), (0, s, c)),  # cara trasera
            ],
        ),
    ]
    if p.con_base:
        piezas.append(Pieza("base", "Base", cara_rectangulo(L, F), e, [ubicar((x0, -F / 2, 0), (1, 0, 0), (0, 0, 1))]))
    return piezas


def avisos(p: ParametrosTareco) -> list[dict[str, str]]:
    if p.construccion == "doblada":
        return []
    return [
        {
            "nivel": "aviso",
            "codigo": "sin_plegado",
            "mensaje": (
                "Construcción cortada: se arma con piezas planas pegadas (dos caras sobre dos laterales "
                "triangulares). Para doblarlo de una sola lámina elija la construcción «doblada»."
            ),
        }
    ]


TARECO = registrar(
    Plantilla(
        codigo="tareco",
        nombre="Tareco porta nombre",
        familia="tarecos",
        version=2,
        descripcion=(
            "Porta nombre de escritorio en V invertida, de doble cara. Doblado (por defecto): una sola lámina "
            "doblada en el vértice, con pestañas de apoyo si lleva base. Cortado: piezas planas pegadas, "
            "dos caras inclinadas sobre dos laterales triangulares, con base opcional."
        ),
        modelo=ParametrosTareco,
        construir=construir,
        dimensiones_esperadas=lambda p: (p.largo, p.fondo_total, p.alto),
        avisos=avisos,
    )
)
