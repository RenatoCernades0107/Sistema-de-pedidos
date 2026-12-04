"""
Piezas dobladas: una sola tira de plancha que se corta plana y se dobla en
caliente.

Una tira plegada se describe por su **fibra media** en el perfil (y, z): un
punto de partida, una dirección y una sucesión de tramos rectos separados por
dobleces. Cada doblez gira la tira un ángulo (positivo: hacia su normal, que es
la dirección de avance girada 90° en sentido antihorario en el plano y-z) con
un radio interior.

De esa descripción salen:
  - el **contorno plano** que corta el láser: `ancho × largo_plano`, menos los
    recortes (una media luna, una ranura…). `largo_plano` es el largo de la
    fibra media: la suma de los tramos rectos más el arco de cada doblez,
    `|ángulo| · (radio interior + e/2)`. Es la estimación habitual para el
    acrílico doblado en caliente;
  - las **líneas de doblez**, en el centro de cada arco, que van al DXF en la
    capa DOBLEZ (no se cortan) y al despiece;
  - el **sólido armado**: el perfil con sus arcos reales extruido a lo ancho
    (eje X), con los recortes quitados en su tramo. Va en `Pieza.armado`, como
    la tira curvada del logo: el corte usa el contorno plano y el 3D, esto.

En el contorno plano la X es el ancho de la tira y la Y avanza a lo largo de
ella desde el punto de partida. La cara z = 0 del contorno extruido es la del
lado contrario a la normal (−e/2 de la fibra media) y la z = e, la del lado de
la normal.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass

from build123d import Edge, Face, Location, Plane, Solid, Vector, Wire

from .base import Pieza, cara_rectangulo, orientar

#: Opciones del parámetro `construccion` de las plantillas que se pueden doblar.
CONSTRUCCIONES = ("doblada", "cortada")
DESCRIPCION_CONSTRUCCION = (
    "«doblada»: de una sola plancha doblada en caliente (con líneas de doblez en el DXF). "
    "«cortada»: piezas planas cortadas y pegadas."
)


@dataclass(frozen=True)
class Doblez:
    """Un doblez de la tira: ángulo en grados (+ hacia la normal) y radio interior en mm."""

    angulo: float
    radio: float = 0.0


@dataclass(frozen=True)
class _Recto:
    s0: float  # dónde empieza a lo largo de la tira (fibra media)
    p: tuple[float, float]  # punto de partida en (y, z)
    t: tuple[float, float]  # dirección de avance
    largo: float

    @property
    def n(self) -> tuple[float, float]:
        return (-self.t[1], self.t[0])


@dataclass(frozen=True)
class _Arco:
    s0: float
    centro: tuple[float, float]
    radio: float  # de la fibra media
    a0: float  # ángulo (rad) del punto de partida visto desde el centro
    giro: float  # ángulo con signo (rad), + antihorario
    signo: int  # +1 si dobla hacia la normal

    @property
    def largo(self) -> float:
        return abs(self.giro) * self.radio


def _rot(v: tuple[float, float], ang: float) -> tuple[float, float]:
    c, s = math.cos(ang), math.sin(ang)
    return (v[0] * c - v[1] * s, v[0] * s + v[1] * c)


def _recorrido(
    tramos: Sequence[float],
    dobleces: Sequence[Doblez],
    espesor: float,
    inicio: tuple[float, float],
    direccion: float,
) -> list[_Recto | _Arco]:
    if len(dobleces) != len(tramos) - 1:
        raise ValueError("Una tira con n tramos lleva n − 1 dobleces.")
    if any(l <= 0 for l in tramos):
        raise ValueError("Todos los tramos de una tira plegada tienen que medir más de cero.")
    h = espesor / 2
    ang = math.radians(direccion)
    t = (math.cos(ang), math.sin(ang))
    p = (float(inicio[0]), float(inicio[1]))
    s = 0.0
    salida: list[_Recto | _Arco] = []
    for i, largo in enumerate(tramos):
        recto = _Recto(s, p, t, float(largo))
        salida.append(recto)
        p = (p[0] + t[0] * largo, p[1] + t[1] * largo)
        s += largo
        if i == len(dobleces):
            break
        d = dobleces[i]
        if d.radio < 0 or abs(d.angulo) < 1e-9 or abs(d.angulo) > 180 + 1e-9:
            raise ValueError("Un doblez va de más de 0° a 180°, con radio interior no negativo.")
        signo = 1 if d.angulo > 0 else -1
        r = d.radio + h
        n = recto.n
        centro = (p[0] + signo * r * n[0], p[1] + signo * r * n[1])
        a0 = math.atan2(p[1] - centro[1], p[0] - centro[0])
        giro = math.radians(d.angulo)
        arco = _Arco(s, centro, r, a0, giro, signo)
        salida.append(arco)
        s += arco.largo
        p = (centro[0] + r * math.cos(a0 + giro), centro[1] + r * math.sin(a0 + giro))
        t = _rot(t, giro)
    return salida


def extension(
    tramos: Sequence[float],
    dobleces: Sequence[Doblez],
    espesor: float,
    inicio: tuple[float, float] = (0.0, 0.0),
    direccion: float = 0.0,
) -> tuple[float, float, float, float]:
    """Caja exacta del perfil de la tira en (y, z): (ymin, ymax, zmin, zmax)."""
    h = espesor / 2
    puntos: list[tuple[float, float]] = []
    for tramo in _recorrido(tramos, dobleces, espesor, inicio, direccion):
        if isinstance(tramo, _Recto):
            n = tramo.n
            for k in (1, -1):
                a = (tramo.p[0] + k * h * n[0], tramo.p[1] + k * h * n[1])
                puntos += [a, (a[0] + tramo.t[0] * tramo.largo, a[1] + tramo.t[1] * tramo.largo)]
            continue
        c = tramo.centro
        a0, a1 = sorted((tramo.a0, tramo.a0 + tramo.giro))
        angulos = [a0, a1]
        # Los extremos del arco en los ejes que caen dentro de su recorrido.
        k = math.ceil(a0 / (math.pi / 2) - 1e-12)
        while k * math.pi / 2 <= a1 + 1e-12:
            angulos.append(k * math.pi / 2)
            k += 1
        for radio in (tramo.radio - h, tramo.radio + h):
            if radio > 1e-9:
                puntos += [(c[0] + radio * math.cos(a), c[1] + radio * math.sin(a)) for a in angulos]
            else:
                puntos.append(c)
    ys, zs = [q[0] for q in puntos], [q[1] for q in puntos]
    return (min(ys), max(ys), min(zs), max(zs))


def puntos_de_tramos(
    tramos: Sequence[float],
    dobleces: Sequence[Doblez],
    espesor: float,
    inicio: tuple[float, float] = (0.0, 0.0),
    direccion: float = 0.0,
) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    """Inicio y fin de la fibra media de cada tramo recto, en (y, z)."""
    salida = []
    for tramo in _recorrido(tramos, dobleces, espesor, inicio, direccion):
        if isinstance(tramo, _Recto):
            fin = (tramo.p[0] + tramo.t[0] * tramo.largo, tramo.p[1] + tramo.t[1] * tramo.largo)
            salida.append((tramo.p, fin))
    return salida


def largo_plano(tramos: Sequence[float], dobleces: Sequence[Doblez], espesor: float) -> float:
    """Largo de la tira acostada: tramos rectos más el arco de la fibra media de cada doblez."""
    return sum(tramos) + sum(math.radians(abs(d.angulo)) * (d.radio + espesor / 2) for d in dobleces)


def _seccion(recorrido: list[_Recto | _Arco], espesor: float, x0: float) -> Face:
    """El perfil de la tira (con sus arcos) como cara en el plano x = x0."""
    h = espesor / 2

    def v(q: tuple[float, float]) -> Vector:
        return Vector(x0, q[0], q[1])

    def lado(k: int) -> list[Edge]:
        """Bordes del lado +normal (k = 1) o −normal (k = −1), en el sentido de avance."""
        aristas: list[Edge] = []
        for tramo in recorrido:
            if isinstance(tramo, _Recto):
                n = tramo.n
                a = (tramo.p[0] + k * h * n[0], tramo.p[1] + k * h * n[1])
                b = (a[0] + tramo.t[0] * tramo.largo, a[1] + tramo.t[1] * tramo.largo)
                aristas.append(Edge.make_line(v(a), v(b)))
            else:
                # El lado de la normal queda hacia el centro si el doblez gira hacia ella.
                radio = tramo.radio - k * tramo.signo * h
                if radio <= 1e-9:
                    continue  # doblez vivo: ese lado es un punto
                c = tramo.centro

                def punto(
                    f: float, radio: float = radio, tramo: _Arco = tramo, c: tuple[float, float] = c
                ) -> tuple[float, float]:
                    ang = tramo.a0 + f * tramo.giro
                    return (c[0] + radio * math.cos(ang), c[1] + radio * math.sin(ang))

                aristas.append(Edge.make_three_point_arc(v(punto(0)), v(punto(0.5)), v(punto(1))))
        return aristas

    izquierda, derecha = lado(1), lado(-1)
    inicio_izq, fin_izq = izquierda[0] @ 0, izquierda[-1] @ 1
    inicio_der, fin_der = derecha[0] @ 0, derecha[-1] @ 1
    bordes = [
        *izquierda,
        Edge.make_line(fin_izq, fin_der),
        *[e.reversed() for e in reversed(derecha)],
        Edge.make_line(inicio_der, inicio_izq),
    ]
    alambre = Wire(bordes)
    if not alambre.is_closed:
        raise ValueError("El perfil de la tira plegada no cierra.")
    return Face(alambre)


def _plano_del_tramo(tramo: _Recto, espesor: float, x0: float) -> Plane:
    """Lleva (u, s, z) del contorno acostado al tramo recto armado."""
    n, h = tramo.n, espesor / 2
    origen = (
        x0,
        tramo.p[0] - tramo.s0 * tramo.t[0] - h * n[0],
        tramo.p[1] - tramo.s0 * tramo.t[1] - h * n[1],
    )
    return Plane(origin=origen, x_dir=(1, 0, 0), z_dir=(0, n[0], n[1]))


def _tramo_de(recorrido: list[_Recto | _Arco], recorte: Face) -> _Recto:
    bb = recorte.bounding_box()
    for tramo in recorrido:
        if isinstance(tramo, _Recto) and tramo.s0 - 1e-6 <= bb.min.Y and bb.max.Y <= tramo.s0 + tramo.largo + 1e-6:
            return tramo
    raise ValueError("Un recorte de una tira plegada tiene que caer entero en un tramo recto, no en un doblez.")


def _solido(
    tramos: Sequence[float],
    dobleces: Sequence[Doblez],
    espesor: float,
    ancho: float,
    x0: float,
    inicio: tuple[float, float],
    direccion: float,
    recortes: Sequence[Face],
) -> Solid:
    recorrido = _recorrido(tramos, dobleces, espesor, inicio, direccion)
    seccion = _seccion(recorrido, espesor, x0)
    solido = Solid.extrude(seccion, Vector(ancho, 0, 0))
    for recorte in recortes:
        plano = _plano_del_tramo(_tramo_de(recorrido, recorte), espesor, x0)
        pasante = Solid.extrude(recorte.moved(Location((0, 0, -1))), Vector(0, 0, espesor + 2)).moved(plano.location)
        solido = solido.cut(pasante)
        if not isinstance(solido, Solid):
            partes = solido.solids()
            if len(partes) != 1:
                raise ValueError("Un recorte parte la tira plegada en dos.")
            solido = partes[0]
    return solido


def media_luna(radio: float, u: float, s: float) -> Face:
    """Recorte circular (media luna si el centro está en un borde) en coordenadas del contorno acostado."""
    return Face(Wire([Edge.make_circle(radio, Plane(origin=(u, s, 0)))]))


def recorte_rectangular(u0: float, s0: float, ancho: float, alto: float) -> Face:
    """Recorte rectangular (una ranura) en coordenadas del contorno acostado."""
    return cara_rectangulo(ancho, alto).moved(Location((u0, s0, 0)))


def inicio_de_tramo(tramos: Sequence[float], dobleces: Sequence[Doblez], espesor: float, indice: int) -> float:
    """Dónde empieza el tramo recto `indice` a lo largo de la tira acostada."""
    return largo_plano(tramos[:indice], dobleces[:indice], espesor)


def tira_plegada(
    id: str,
    nombre: str,
    *,
    ancho: float,
    tramos: Sequence[float],
    dobleces: Sequence[Doblez],
    espesor: float,
    x0: float,
    inicio: tuple[float, float],
    direccion: float,
    recortes: Sequence[Face] = (),
    ubicacion: Location | None = None,
) -> Pieza:
    """
    Una pieza que se corta plana y se dobla: `ancho` a lo largo del eje X (desde
    `x0`), y su fibra media en el perfil (y, z) empezando en `inicio`, con
    dirección `direccion` (grados desde +Y hacia +Z), los `tramos` rectos y los
    `dobleces` entre ellos. Los `recortes` van en coordenadas del contorno
    acostado (u a lo ancho, s a lo largo) y cada uno dentro de un tramo recto.
    `ubicacion` mueve la tira armada (para doblarla en otro plano que el y-z).
    """
    tramos = [float(t) for t in tramos]
    dobleces = list(dobleces)
    recortes = list(recortes)
    # Valida el recorrido (y los recortes) ya al construir, no al armar el 3D.
    recorrido = _recorrido(tramos, dobleces, espesor, inicio, direccion)
    for recorte in recortes:
        _tramo_de(recorrido, recorte)

    largo = largo_plano(tramos, dobleces, espesor)
    contorno = cara_rectangulo(ancho, largo)
    for recorte in recortes:
        caras = (contorno - recorte).faces()
        if len(caras) != 1:
            raise ValueError("Un recorte parte la tira plegada en dos.")
        contorno = caras[0]

    lineas = []
    for tramo in recorrido:
        if isinstance(tramo, _Arco):
            s = tramo.s0 + tramo.largo / 2
            lineas.append(Edge.make_line(Vector(0, s, 0), Vector(ancho, s, 0)))

    plural = "doblez" if len(dobleces) == 1 else "dobleces"
    return Pieza(
        id,
        f"{nombre} ({len(dobleces)} {plural})",
        orientar(contorno),
        espesor,
        [ubicacion or Location()],
        dobleces=lineas,
        armado=lambda e: _solido(tramos, dobleces, e, ancho, x0, inicio, direccion, recortes),
    )


@dataclass(frozen=True)
class Perfil:
    """Una tira ya resuelta: lista para `tira_plegada`, apoyada en z = 0 y centrada en y."""

    tramos: list[float]
    dobleces: list[Doblez]
    inicio: tuple[float, float]
    direccion: float
    #: Lo que mide en y (de punta a punta) y el largo que se ajustó.
    fondo: float
    largo: float


def ajustar_alto(
    tramos_de: Callable[[float], list[float]],
    dobleces: Sequence[Doblez],
    espesor: float,
    direccion: float,
    alto: float,
    estimado: float | None = None,
) -> Perfil:
    """
    Busca el largo `L` con el que la tira `tramos_de(L)` mide `alto` de alto (la
    altura es lineal en L mientras no cambie qué punto queda más alto o más
    bajo: se afina con un par de pasos de secante). La apoya en z = 0 y la
    centra en y. `estimado` es un largo de partida cercano (si se conoce).
    Lanza `ValueError` si no hay un largo positivo que sirva.
    """
    dobleces = list(dobleces)

    def altura(L: float) -> float:
        _, _, z0, z1 = extension(tramos_de(L), dobleces, espesor, (0.0, 0.0), direccion)
        return z1 - z0

    a, b = (estimado, estimado + 1.0) if estimado else (alto / 2, alto)
    ha, hb = altura(a), altura(b)
    for _ in range(6):
        if abs(hb - ha) < 1e-12:
            raise ValueError("La altura de la tira no depende del largo.")
        c = b + (alto - hb) * (b - a) / (hb - ha)
        if c <= 0:
            raise ValueError("No entra: la tira queda más alta que lo pedido.")
        a, ha, b, hb = b, hb, c, altura(c)
        if abs(hb - alto) < 1e-9:
            break
    tramos = tramos_de(b)
    y0, y1, z0, _ = extension(tramos, dobleces, espesor, (0.0, 0.0), direccion)
    return Perfil(tramos, dobleces, (-(y0 + y1) / 2, -z0), direccion, y1 - y0, b)
