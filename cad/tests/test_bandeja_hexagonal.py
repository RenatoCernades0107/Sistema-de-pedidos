"""Bandeja con compartimentos y ánfora hexagonal: mismas garantías que la caja."""

from __future__ import annotations

import math

import pytest

from motor.exportar import exportar_dxf, exportar_glb, exportar_step
from motor.plantillas import obtener
from motor.plantillas.base import ErrorParametros
from motor.validacion import interferencias, validar

from conftest import leer_dxf

CASOS = [
    ("bandeja", {}),
    ("bandeja", {"divisiones_largo": 2}),
    ("bandeja", {"divisiones_ancho": 1}),
    ("bandeja", {"divisiones_largo": 3, "divisiones_ancho": 2}),
    ("bandeja", {"divisiones_largo": 2, "divisiones_ancho": 1, "alto_divisiones": 30, "espesor": 4}),
    ("bandeja", {"ceja": 5, "radio_esquinas": 15, "divisiones_largo": 1}),
    ("bandeja", {"radio_esquinas": 20}),
    ("anfora_hexagonal", {}),
    ("anfora_hexagonal", {"radio_esquinas": 10}),
    ("anfora_hexagonal", {"radio_esquinas": 2, "espesor": 4}),
    ("anfora_hexagonal", {"con_parantes": True, "alto": 1000}),
    ("anfora_hexagonal", {"con_parantes": True, "alto": 1000, "radio_esquinas": 25, "ancho": 300}),
]


def _id(caso) -> str:
    codigo, p = caso
    return f"{codigo}-" + ("-".join(f"{k}{v}" for k, v in p.items()) or "defecto")


@pytest.fixture(params=CASOS, ids=_id, scope="module")
def caso(request):
    codigo, p = request.param
    plantilla = obtener(codigo)
    return plantilla, plantilla.disenar(p)


def test_medidas_e_interferencias(caso):
    plantilla, diseno = caso
    real = diseno.dimensiones()
    assert (real["x"], real["y"], real["z"]) == pytest.approx(plantilla.dimensiones_esperadas(diseno.parametros), abs=0.01)
    assert interferencias(diseno) == []
    assert [v for v in validar(diseno) if v["nivel"] == "error"] == []
    assert diseno.caja[0][2] == pytest.approx(0, abs=0.01)


def test_nada_queda_flotando(caso):
    _, diseno = caso
    union = diseno.instancias[0].solido
    for inst in diseno.instancias[1:]:
        union = union.fuse(inst.solido)
    assert len(union.solids()) == 1
    assert union.volume == pytest.approx(sum(i.solido.volume for i in diseno.instancias), rel=1e-6)


def test_exportaciones(caso):
    _, diseno = caso
    leer_dxf(exportar_dxf(diseno))
    assert exportar_glb(diseno)[:4] == b"glTF"
    assert exportar_step(diseno).startswith(b"ISO-10303-21")


def test_compartimentos():
    cuenta = lambda q: {d["id"]: d["cantidad"] for d in obtener("bandeja").disenar(q).despiece()}  # noqa: E731
    assert cuenta({}) == {"base": 1, "frente": 2, "lateral": 2}
    assert cuenta({"divisiones_largo": 3, "divisiones_ancho": 2}) == {
        "base": 1, "frente": 2, "lateral": 2, "separador_ancho": 3, "separador_largo": 2,
    }


def test_piezas_del_anfora_hexagonal():
    cuenta = lambda q: {d["id"]: d["cantidad"] for d in obtener("anfora_hexagonal").disenar(q).despiece()}  # noqa: E731
    assert cuenta({}) == {"base": 1, "pared": 6, "tapa": 1}
    assert cuenta({"con_parantes": True, "alto": 1000}) == {"base": 1, "pared": 6, "tapa": 1, "parante": 3, "pie": 1}


def test_boleado_de_la_tapa_hexagonal():
    area = lambda q: {d["id"]: d for d in obtener("anfora_hexagonal").disenar(q).despiece()}["tapa"]["area_mm2"]  # noqa: E731
    r = 10
    # cada punta de 120° pierde r² (cot 60° − π/6)
    assert area({}) - area({"radio_esquinas": r}) == pytest.approx(6 * r * r * (1 / math.tan(math.pi / 3) - math.pi / 6), rel=1e-4)


@pytest.mark.parametrize(
    "codigo, parametros, campo",
    [
        ("bandeja", {"divisiones_largo": 20, "largo": 100}, "divisiones_largo"),
        ("bandeja", {"alto_divisiones": 80}, "alto_divisiones"),
        ("bandeja", {"ceja": 50, "ancho": 100}, "ancho"),
        ("anfora_hexagonal", {"largo_ranura": 240}, "largo_ranura"),
        ("anfora_hexagonal", {"con_parantes": True, "alto": 620}, "alto_parantes"),
        ("anfora_hexagonal", {"con_parantes": True, "alto": 1000, "ancho_parante": 200}, "ancho_parante"),
    ],
)
def test_parametros_invalidos(codigo, parametros, campo):
    with pytest.raises(ErrorParametros) as e:
        obtener(codigo).disenar(parametros)
    assert campo in {x["campo"] for x in e.value.errores}
