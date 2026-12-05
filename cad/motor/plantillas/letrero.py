"""
Plantilla «letrero»: placa de letrero con esquinas redondeadas, agujeros de
fijación y texto grabado.

`ancho` (X) y `alto` (Y) son las medidas de la placa; el letrero se modela
acostado, con el espesor en Z (una o dos placas).

Convención de armado:
  - Placa frontal `ancho × alto` con esquinas de radio `radio_esquinas` (arcos
    reales en el DXF). Lleva el texto en la capa GRABADO, centrado, de
    `alto_texto` mm de alto (o menos, si así no entra entre márgenes).
  - Agujeros (0, 2 o 4) de `diametro_agujero` a `margen_agujero` de los bordes
    (centro del agujero): 2 = arriba a los costados, 4 = en las esquinas. Sirven
    para tornillos o para separadores (chapetones) de pared.
  - Con `doble_capa`, una placa trasera igual (sin grabado) pegada **debajo** de
    la frontal, con los mismos agujeros: el letrero de dos placas.

Logo (`logo` ≠ «ninguno»): el contorno que se sube al chat (un PDF vectorial,
`cad_contornos`), escalado a `alto_logo` (o menos, si no entra entre los
márgenes) y centrado; con texto, el logo va arriba y el texto debajo. Los datos
del contorno (`contorno_datos`) los añade la app a partir de `contorno`, como en
la plantilla «logo». Tres tipos de letrero:
  - «grabado»: el borde del logo va a la capa GRABADO de la placa frontal.
  - «calado»: el logo se corta atravesando la placa frontal (solo su borde de
    afuera: las islas de adentro, como el centro de una «O», se caerían).
  - «relieve»: el logo se corta en otra plancha de `espesor_logo` y se pega
    **encima** de la placa frontal.
"""

from __future__ import annotations

from typing import Literal

from build123d import Edge, Location
from pydantic import Field

from pydantic.json_schema import SkipJsonSchema

from .base import Parametros, Pieza, Plantilla, con_agujeros, ubicar
from .contorno import ContornoInvalido, caras_de_trazos, leer_contorno
from .formas import cara_redondeada, caras_texto, circulo

#: El valor de `contorno` que dibuja la forma de ejemplo (la misma de la plantilla «logo»).
MUESTRA = "muestra"
#: Separación entre el logo y el texto, en mm.
SEPARACION_LOGO_TEXTO = 5.0
from .registro import registrar


class ParametrosLetrero(Parametros):
    ancho: float = Field(200, title="Ancho", description="Ancho de la placa, en mm (eje X).", ge=20, le=2400)
    alto: float = Field(150, title="Alto", description="Alto de la placa, en mm (eje Y).", ge=20, le=1200)
    espesor: float = Field(3, title="Espesor", description="Grosor de cada placa, en mm.", ge=1, le=20)
    radio_esquinas: float = Field(
        10, title="Radio de las esquinas", description="Radio de las esquinas redondeadas, en mm (0 = vivas).", ge=0, le=300
    )
    texto: str = Field(
        "PLEXIACRIL",
        title="Texto",
        description="Texto que se graba en la placa. Vacío para no grabar nada.",
        max_length=60,
    )
    alto_texto: float = Field(
        30, title="Alto del texto", description="Altura máxima del texto grabado, en mm.", ge=3, le=1000
    )
    agujeros: Literal["0", "2", "4"] = Field(
        "4", title="Agujeros", description="Cantidad de agujeros de fijación: 0, 2 (arriba) o 4 (esquinas)."
    )
    diametro_agujero: float = Field(
        5, title="Diámetro de los agujeros", description="Diámetro de cada agujero, en mm.", ge=2, le=40
    )
    margen_agujero: float = Field(
        12,
        title="Margen de los agujeros",
        description="Distancia del centro de cada agujero a los bordes, en mm.",
        ge=3,
        le=200,
    )
    doble_capa: bool = Field(False, title="Doble capa", description="Agrega una placa trasera igual, pegada.")
    logo: Literal["ninguno", "grabado", "calado", "relieve"] = Field(
        "ninguno",
        title="Logo",
        description=(
            "Qué se hace con el logo subido: «grabado» en la placa, «calado» (cortado a través de la placa) "
            "o «relieve» (cortado en otra plancha y pegado encima)."
        ),
    )
    contorno: str = Field(
        MUESTRA,
        title="Contorno del logo",
        description="El logo sacado del PDF que se sube al chat (lo pone el chat). «muestra» dibuja una forma de ejemplo.",
        min_length=1,
        max_length=64,
    )
    alto_logo: float = Field(60, title="Alto del logo", description="Altura máxima del logo, en mm.", ge=5, le=1200)
    espesor_logo: float = Field(
        3, title="Espesor del logo", description="Solo en relieve: grosor de la plancha del logo, en mm.", ge=1, le=20
    )
    #: Los datos del contorno, que añade la app. No es un parámetro que se edite.
    contorno_datos: SkipJsonSchema[str] = Field("", exclude=True, max_length=2_200_000)

    def datos_logo(self) -> str:
        if self.contorno_datos:
            return self.contorno_datos
        if self.contorno == MUESTRA:
            from .logo import _MUESTRA_DATOS

            return _MUESTRA_DATOS
        raise ContornoInvalido(
            f"No llegaron los datos del contorno «{self.contorno}». Sube el logo al chat en un PDF vectorial "
            "y usa el contorno que te devuelva."
        )

    @property
    def centros(self) -> list[tuple[float, float]]:
        A, B, m = self.ancho, self.alto, self.margen_agujero
        if self.agujeros == "0":
            return []
        arriba = [(m, B - m), (A - m, B - m)]
        return arriba if self.agujeros == "2" else [(m, m), (A - m, m)] + arriba

    @property
    def margen_texto(self) -> float:
        """Franja libre a cada costado del texto: deja pasar los agujeros."""
        hay = self.agujeros != "0"
        return (self.margen_agujero + self.diametro_agujero) if hay else max(self.radio_esquinas / 2, 5)

    def comprobar(self) -> list[tuple[str, str]]:
        errores: list[tuple[str, str]] = []
        if 2 * self.radio_esquinas > min(self.ancho, self.alto):
            errores.append(("radio_esquinas", "El radio no puede pasar de la mitad del lado menor."))
        if self.agujeros != "0":
            r, m = self.diametro_agujero / 2, self.margen_agujero
            if m - r < self.espesor:
                errores.append(("margen_agujero", "Los agujeros quedan demasiado cerca del borde."))
            if 2 * m + 2 * r + self.espesor > min(self.ancho, self.alto):
                errores.append(("margen_agujero", "Los agujeros no entran en la placa."))
            # un agujero en una esquina redondeada debe quedar dentro del arco
            rr = self.radio_esquinas
            if rr > m and ((rr - m) * 2**0.5 + r) > rr - self.espesor:
                errores.append(("margen_agujero", "Con este radio de esquina los agujeros se salen de la placa."))
        if self.texto.strip() and self.ancho - 2 * self.margen_texto < 10:
            errores.append(("texto", "No queda espacio para el texto entre los agujeros."))
        if self.texto.strip() and self.alto_texto > self.alto - 2 * self.espesor:
            errores.append(("alto_texto", "El texto es más alto que la placa."))
        if self.logo != "ninguno":
            try:
                caras_logo(self)
            except ContornoInvalido as e:
                errores.append(("contorno", str(e)))
                return errores
            if _alto_bloques(self) > self.alto - 2 * self.margen_vertical:
                errores.append(("alto_logo", "El logo y el texto no entran en el alto de la placa."))
        return errores

    @property
    def margen_vertical(self) -> float:
        """Franja libre arriba y abajo del logo y el texto: la de los agujeros, o dos espesores."""
        return (self.margen_agujero + self.diametro_agujero) if self.agujeros != "0" else max(2 * self.espesor, 5)


def _caras_texto(p: ParametrosLetrero):
    return caras_texto(p.texto.strip(), p.alto_texto, p.ancho - 2 * p.margen_texto) if p.texto.strip() else []


def _medida(caras) -> tuple[float, float]:
    if not caras:
        return (0.0, 0.0)
    return (max(c.bounding_box().max.X for c in caras), max(c.bounding_box().max.Y for c in caras))


def caras_logo(p: ParametrosLetrero):
    """Las formas del logo escaladas a `alto_logo` (o al ancho libre), con la esquina de su caja en el origen."""
    if p.logo == "ninguno":
        return []
    caras = caras_de_trazos(leer_contorno(p.datos_logo())["trazos"])
    cajas = [c.bounding_box() for c in caras]
    x0, y0 = min(b.min.X for b in cajas), min(b.min.Y for b in cajas)
    w, h = max(b.max.X for b in cajas) - x0, max(b.max.Y for b in cajas) - y0
    k = min(p.alto_logo / h, (p.ancho - 2 * p.margen_texto) / w)
    return [c.moved(Location((-x0, -y0, 0))).scale(k) for c in caras]


def _alto_bloques(p: ParametrosLetrero) -> float:
    altos = [h for h in (_medida(caras_logo(p))[1], _medida(_caras_texto(p))[1]) if h > 0]
    return sum(altos) + SEPARACION_LOGO_TEXTO * (len(altos) - 1)


def _acomodo(p: ParametrosLetrero):
    """Logo arriba y texto debajo, centrados en la placa: (caras del logo, caras del texto), ya en su sitio."""
    logo, texto = caras_logo(p), _caras_texto(p)
    (wl, hl), (wt, ht) = _medida(logo), _medida(texto)
    y = (p.alto + _alto_bloques(p)) / 2  # borde de arriba del bloque
    salida = []
    for caras, w, h in ((logo, wl, hl), (texto, wt, ht)):
        if not caras:
            salida.append([])
            continue
        y -= h
        mover = Location(((p.ancho - w) / 2, y, 0))
        salida.append([c.moved(mover) for c in caras])
        y -= SEPARACION_LOGO_TEXTO
    return salida[0], salida[1]


def grabado(p: ParametrosLetrero) -> list[Edge]:
    logo, texto = _acomodo(p)
    caras = texto + (logo if p.logo == "grabado" else [])
    return [arista for cara in caras for arista in cara.edges()]


def construir(p: ParametrosLetrero) -> list[Pieza]:
    A, B, e = p.ancho, p.alto, p.espesor
    agujeros = [circulo(x, y, p.diametro_agujero) for x, y in p.centros]
    placa = con_agujeros(cara_redondeada(A, B, p.radio_esquinas), agujeros)
    logo, _ = _acomodo(p)
    frontal = con_agujeros(placa, [c.outer_wire() for c in logo]) if p.logo == "calado" else placa
    x0, y0 = -A / 2, -B / 2
    z_frente = e if p.doble_capa else 0
    nombre = "Placa frontal con logo calado" if p.logo == "calado" else "Placa frontal"
    piezas = [
        Pieza("placa", nombre, frontal, e, [ubicar((x0, y0, z_frente), (1, 0, 0), (0, 0, 1))], grabado=grabado(p))
    ]
    if p.doble_capa:
        piezas.append(Pieza("placa_trasera", "Placa trasera", placa, e, [ubicar((x0, y0, 0), (1, 0, 0), (0, 0, 1))]))
    if p.logo == "relieve":
        varias = len(logo) > 1
        for i, cara in enumerate(logo, 1):
            piezas.append(
                Pieza(
                    f"logo_{i}",
                    f"Logo{f' {i}' if varias else ''}",
                    cara,
                    p.espesor_logo,
                    [ubicar((x0, y0, z_frente + e), (1, 0, 0), (0, 0, 1))],
                )
            )
    return piezas


def _alto_total(p: ParametrosLetrero) -> float:
    return p.espesor * (2 if p.doble_capa else 1) + (p.espesor_logo if p.logo == "relieve" else 0)


LETRERO = registrar(
    Plantilla(
        codigo="letrero",
        nombre="Letrero",
        familia="letreros",
        version=1,
        descripcion=(
            "Placa de letrero con esquinas redondeadas, agujeros de fijación, texto grabado, "
            "segunda placa opcional y logo subido: grabado, calado o en relieve."
        ),
        modelo=ParametrosLetrero,
        construir=construir,
        dimensiones_esperadas=lambda p: (p.ancho, p.alto, _alto_total(p)),
    )
)
