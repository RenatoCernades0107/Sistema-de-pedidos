"""Caja a medida: lados quitados, ceja y esquinas boleadas."""

from __future__ import annotations

import math

import pytest

from motor.exportar import exportar_dxf
from motor.plantillas import obtener
from motor.plantillas.base import ErrorParametros
from motor.validacion import interferencias, validar

from conftest import leer_dxf

CASOS = [
    {"con_frente": False},
    {"con_frente": False, "con_lateral_izquierdo": False},
    {"con_fondo": False, "con_lateral_derecho": False, "radio_esquinas": 20},
    {"con_lateral_izquierdo": False, "con_lateral_derecho": False, "radio_esquinas": 15},
    {"ceja": 5, "radio_esquinas": 12},
    {"ceja": 5, "radio_esquinas": 12, "con_tapa": True, "tipo_tapa": "con_pestana", "ranura": "tapa"},
    {"radio_esquinas": 10, "ranura": "frente", "con_fondo": False},
    {"radio_esquinas": 30, "con_tapa": True},
    {"construccion": "doblada", "radio_esquinas": 20},
    {"construccion": "doblada", "radio_esquinas": 20, "con_tapa": True, "tipo_tapa": "con_pestana"},
    {"construccion": "doblada", "forma_doblez": "u", "radio_esquinas": 15},
    {"tipo_union": "encastre", "con_tapa": True, "radio_esquinas": 10},
]


def _sin_flotar(diseno) -> bool:
    union = diseno.instancias[0].solido
    for inst in diseno.instancias[1:]:
        union = union.fuse(inst.solido)
    return len(union.solids()) == 1


@pytest.mark.parametrize("parametros", CASOS, ids=lambda p: "-".join(f"{k}{v}" for k, v in p.items()))
def test_armado_valido(parametros):
    diseno = obtener("caja").disenar(parametros)
    real = diseno.dimensiones()
    assert (real["x"], real["y"], real["z"]) == pytest.approx((200, 150, 100), abs=0.01)
    assert interferencias(diseno) == []
    assert [v for v in validar(diseno) if v["nivel"] == "error"] == []
    assert _sin_flotar(diseno)
    leer_dxf(exportar_dxf(diseno))


def test_lados_quitados_reducen_las_piezas():
    cuenta = lambda q: {d["id"]: d["cantidad"] for d in obtener("caja").disenar(q).despiece()}  # noqa: E731
    assert cuenta({"con_frente": False}) == {"base": 1, "fondo": 1, "lateral": 2}
    assert cuenta({"con_lateral_derecho": False}) == {"base": 1, "frente": 2, "lateral": 1}
    # sin frente, los laterales llegan hasta el borde
    lat = {d["id"]: d for d in obtener("caja").disenar({"con_frente": False}).despiece()}["lateral"]
    assert lat["ancho_mm"] == pytest.approx(150 - 3)


def test_boleado_quita_area_solo_donde_es_libre():
    area = lambda q, i: {d["id"]: d for d in obtener("caja").disenar(q).despiece()}[i]["area_mm2"]  # noqa: E731
    r = 20
    esquina = r * r * (1 - math.pi / 4)
    # sin tapa: las dos puntas de arriba del frente
    assert area({"radio_esquinas": r}, "frente") == pytest.approx(200 * 97 - 2 * esquina, rel=1e-6)
    # los laterales topan con frente y fondo: quedan vivos
    assert area({"radio_esquinas": r}, "lateral") == pytest.approx(144 * 97, rel=1e-6)
    # la base tiene paredes encima en sus cuatro esquinas: viva
    assert area({"radio_esquinas": r}, "base") == pytest.approx(200 * 150, rel=1e-6)
    # con tapa, las paredes la sostienen (vivas) y la tapa se bolea
    assert area({"radio_esquinas": r, "con_tapa": True}, "frente") == pytest.approx(200 * 94, rel=1e-6)
    assert area({"radio_esquinas": r, "con_tapa": True}, "tapa") == pytest.approx(200 * 150 - 4 * esquina, rel=1e-6)
    # sin frente ni lateral izquierdo, la esquina delantera izquierda de la base queda libre
    assert area({"radio_esquinas": r, "con_frente": False, "con_lateral_izquierdo": False}, "base") == pytest.approx(
        200 * 150 - esquina, rel=1e-6
    )


@pytest.mark.parametrize(
    "parametros, campo",
    [
        ({"con_frente": False, "con_fondo": False, "con_lateral_izquierdo": False, "con_lateral_derecho": False},
         "con_frente"),
        ({"con_frente": False, "tipo_union": "encastre"}, "con_frente"),
        ({"con_frente": False, "construccion": "doblada"}, "con_frente"),
        ({"ceja": 5, "tipo_union": "encastre"}, "ceja"),
        ({"ranura": "frente", "con_frente": False}, "ranura"),
        ({"construccion": "doblada", "radio_esquinas": 4}, "radio_esquinas"),
        ({"construccion": "doblada", "radio_esquinas": 80}, "radio_esquinas"),
    ],
)
def test_combinaciones_invalidas(parametros, campo):
    with pytest.raises(ErrorParametros) as e:
        obtener("caja").disenar(parametros)
    assert campo in {x["campo"] for x in e.value.errores}
