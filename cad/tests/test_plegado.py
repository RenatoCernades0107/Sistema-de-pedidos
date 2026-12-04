"""Piezas dobladas: largo plano, sólido armado, líneas de doblez y la construcción doblada de cada plantilla."""

from __future__ import annotations

import math

import pytest
from build123d import GeomType
from conftest import leer_dxf

from motor.exportar import (
    PiezaEnPlancha,
    PlanchaAcomodada,
    exportar_dxf,
    exportar_dxf_planchas,
    validar_planchas,
)
from motor.plantillas import obtener
from motor.plantillas.plegado import (
    Doblez,
    extension,
    largo_plano,
    media_luna,
    tira_plegada,
)
from motor.validacion import validar


def _tira(**extra):
    base = {
        "ancho": 100, "tramos": [50, 80], "dobleces": [Doblez(90, 3)], "espesor": 3,
        "x0": 0, "inicio": (0, 1.5), "direccion": 0,
    }
    return tira_plegada("tira", "Tira", **{**base, **extra})


def test_largo_plano_es_la_fibra_media():
    # 90° con radio interior 3 y espesor 3: arco de la fibra media π/2 · 4.5
    assert largo_plano([50, 80], [Doblez(90, 3)], 3) == pytest.approx(130 + math.pi / 2 * 4.5)
    assert largo_plano([10, 10, 10, 10], [Doblez(90, 0), Doblez(-180, 1), Doblez(90, 0)], 2) == pytest.approx(
        40 + math.pi / 2 * 1 + math.pi * 2 + math.pi / 2 * 1
    )


def test_tira_con_un_doblez():
    pieza = _tira()
    assert (pieza.ancho_mm, pieza.alto_mm) == pytest.approx((100, 130 + math.pi / 2 * 4.5))
    assert len(pieza.dobleces) == 1 and pieza.nombre == "Tira (1 doblez)"
    solido = pieza.solido_local
    assert solido.is_valid
    # el volumen armado es el área plana por el espesor (el arco de la fibra media)
    assert solido.volume == pytest.approx(pieza.area_mm2 * 3, rel=1e-9)
    caja = solido.bounding_box()
    # tramo acostado de 50 + arco (4.5 de radio medio) + 1.5 de medio espesor; sube 80 + 4.5 + 1.5
    assert (caja.size.X, caja.size.Y, caja.size.Z) == pytest.approx((100, 50 + 4.5 + 1.5, 1.5 + 4.5 + 80))
    assert extension([50, 80], [Doblez(90, 3)], 3, (0, 1.5)) == pytest.approx((0, 56, 0, 86))


def test_recorte_en_un_tramo_recto():
    pieza = _tira(recortes=[media_luna(10, 100, 100)])
    hueco = math.pi * 10**2 / 2
    assert pieza.area_mm2 == pytest.approx(100 * (130 + math.pi / 2 * 4.5) - hueco, rel=1e-6)
    assert pieza.solido_local.volume == pytest.approx(pieza.area_mm2 * 3, rel=1e-6)
    with pytest.raises(ValueError, match="tramo recto"):
        _tira(recortes=[media_luna(5, 50, 52)])  # cae en el doblez


def test_despiece_y_dxf_con_dobleces():
    diseno = obtener("porta_afiche").disenar({})
    (funda,) = diseno.despiece()
    assert funda["cantidad_dobleces"] == 3
    assert funda["dobleces"].count("M") == 3
    doc = leer_dxf(exportar_dxf(diseno))
    doblez = [e for e in doc.modelspace() if e.dxf.layer == "DOBLEZ"]
    assert len(doblez) == 3 and all(e.dxftype() == "LINE" and e.dxf.color == 5 for e in doblez)
    # cada línea de doblez cruza la tira de lado a lado
    assert all(abs(e.dxf.end[0] - e.dxf.start[0]) == pytest.approx(210) for e in doblez)


def test_dxf_por_plancha_lleva_los_dobleces():
    diseno = obtener("alzador").disenar({})
    pieza = diseno.piezas[0]
    for rotada in (False, True):
        planchas = [PlanchaAcomodada(1000, 1000, [PiezaEnPlancha(pieza.id, 1, 0, 0, rotada)])]
        validar_planchas(diseno, planchas)
        doc = leer_dxf(exportar_dxf_planchas(diseno, planchas))
        assert sum(e.dxf.layer == "DOBLEZ" for e in doc.modelspace()) == 2
    doc = leer_dxf(exportar_dxf_planchas(diseno, planchas))
    assert sum(e.dxf.layer == "DOBLEZ" for e in doc.modelspace()) == 2


def test_porta_afiche_doblado_es_una_funda_en_t():
    diseno = obtener("porta_afiche").disenar({})
    assert [p.id for p in diseno.piezas] == ["funda"]
    solido = diseno.instancias[0].solido
    # la ranura del afiche: a media altura, entre frente (−y) y dorso (+y) hay 3 mm libres
    corte = solido.bounding_box()
    assert (corte.size.X, corte.size.Y, corte.size.Z) == pytest.approx((210, 80, 300))
    frente = [f for f in solido.faces() if f.geom_type == GeomType.PLANE and abs(f.normal_at().Y) > 0.99]
    caras_y = sorted({round(f.center().Y, 3) for f in frente if f.bounding_box().size.Z > 200})
    assert caras_y == pytest.approx([-4.5, -1.5, 1.5, 4.5])
    # la media luna: solo en el frente (−y), al costado derecho (+x), a media altura
    (luna,) = [f for f in solido.faces() if f.geom_type == GeomType.CYLINDER and f.bounding_box().size.X < 50]
    b = luna.bounding_box()
    assert b.max.X == pytest.approx(105) and b.size.X == pytest.approx(15)
    assert b.max.Y == pytest.approx(-1.5) and b.min.Y == pytest.approx(-4.5)
    izquierda = obtener("porta_afiche").disenar({"lado_media_luna": "izquierda"}).instancias[0].solido
    (luna,) = [f for f in izquierda.faces() if f.geom_type == GeomType.CYLINDER and f.bounding_box().size.X < 50]
    assert luna.bounding_box().min.X == pytest.approx(-105)


def test_holgura_del_afiche():
    solido = obtener("porta_afiche").disenar({"holgura": 8}).instancias[0].solido
    caras_y = sorted(
        {
            round(f.center().Y, 3)
            for f in solido.faces()
            if f.geom_type == GeomType.PLANE and abs(f.normal_at().Y) > 0.99 and f.bounding_box().size.Z > 200
        }
    )
    assert caras_y[1:3] == pytest.approx([-4, 4])  # las caras de adentro, a 8 mm


@pytest.mark.parametrize(
    "codigo, parametros, dobleces",
    [
        ("porta_afiche", {}, 3),
        ("tareco", {}, 1),
        ("tareco", {"con_base": True}, 3),
        ("atril", {}, 3),
        ("atril", {"con_ceja": False}, 2),
        ("alzador", {}, 2),
        ("display", {"niveles": 3}, 6),
        ("caja", {"construccion": "doblada"}, 3),
        ("caja", {"construccion": "doblada", "forma_doblez": "u"}, 2),
    ],
)
def test_cuantos_dobleces(codigo, parametros, dobleces):
    diseno = obtener(codigo).disenar(parametros)
    assert sum(p["cantidad_dobleces"] for p in diseno.despiece()) == dobleces
    assert [v for v in validar(diseno) if v["nivel"] == "error"] == []


def test_la_caja_sigue_cortada_por_defecto():
    assert obtener("caja").disenar({}).parametros.construccion == "cortada"
    for codigo in ("porta_afiche", "tareco", "atril", "alzador", "display"):
        assert obtener(codigo).disenar({}).parametros.construccion == "doblada"


def test_caja_doblada_no_lleva_encastre():
    from motor.plantillas.base import ErrorParametros

    with pytest.raises(ErrorParametros) as error:
        obtener("caja").disenar({"construccion": "doblada", "tipo_union": "encastre"})
    assert "tipo_union" in [e["campo"] for e in error.value.errores]


@pytest.mark.parametrize("forma", ["paredes", "u"])
def test_caja_doblada_con_ranura_y_tapa(forma):
    diseno = obtener("caja").disenar(
        {"construccion": "doblada", "forma_doblez": forma, "ranura": "frente", "con_tapa": True, "tipo_tapa": "con_pestana"}
    )
    assert diseno.dimensiones() == {"x": 200, "y": 150, "z": 100}
    assert [v for v in validar(diseno) if v["nivel"] == "error"] == []
    tira = next(p for p in diseno.piezas if p.dobleces)
    assert len(tira.contorno.inner_wires()) == 1  # la ranura
