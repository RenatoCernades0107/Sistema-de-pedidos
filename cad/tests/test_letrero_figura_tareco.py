"""Letrero con logo, figura encajonada sin logo y tareco con canal."""

from __future__ import annotations

import pytest

from motor.exportar import exportar_dxf, exportar_glb, exportar_step
from motor.plantillas import obtener
from motor.plantillas.base import ErrorParametros
from motor.validacion import interferencias, validar

from conftest import leer_dxf

LOGO = {"texto": "", "contorno": "muestra"}

CASOS = [
    ("letrero", {**LOGO, "logo": "grabado"}),
    ("letrero", {**LOGO, "logo": "calado"}),
    ("letrero", {**LOGO, "logo": "relieve", "alto_logo": 80, "espesor_logo": 5}),
    ("letrero", {**LOGO, "logo": "relieve", "doble_capa": True, "agujeros": "0"}),
    ("letrero", {**LOGO, "logo": "calado", "agujeros": "2", "ancho": 400, "alto": 300, "alto_logo": 150}),
    ("logo", {"forma": "rectangulo"}),
    ("logo", {"forma": "rectangulo", "radio_esquinas": 40, "con_fondo": False}),
    ("logo", {"forma": "ovalo"}),
    ("logo", {"forma": "ovalo", "ancho": 200, "alto": 200}),
    ("logo", {"forma": "ovalo", "ancho": 150, "alto": 260}),
    ("tareco", {"con_canal": True}),
    ("tareco", {"con_canal": True, "angulo": 50, "largo": 300, "alto": 105}),
    ("tareco", {"con_canal": True, "angulo": 80, "espesor": 3}),
    ("tareco", {"con_canal": True, "ancho_canal": 12, "alto_ceja": 15, "alto": 140}),
]


def _id(caso) -> str:
    codigo, p = caso
    return f"{codigo}-" + "-".join(f"{k}{v}" for k, v in p.items())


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


def test_exportaciones(caso):
    _, diseno = caso
    leer_dxf(exportar_dxf(diseno))
    assert exportar_glb(diseno)[:4] == b"glTF"
    assert exportar_step(diseno).startswith(b"ISO-10303-21")


def _despiece(codigo, q):
    return {d["id"]: d for d in obtener(codigo).disenar(q).despiece()}


def test_tres_tipos_de_letrero():
    sin = _despiece("letrero", {**LOGO, "agujeros": "0"})["placa"]["area_mm2"]
    grabado = _despiece("letrero", {**LOGO, "agujeros": "0", "logo": "grabado"})
    calado = _despiece("letrero", {**LOGO, "agujeros": "0", "logo": "calado"})
    relieve = _despiece("letrero", {**LOGO, "agujeros": "0", "logo": "relieve"})
    assert grabado["placa"]["area_mm2"] == pytest.approx(sin)  # el grabado no corta
    assert set(grabado) == {"placa"}
    # el calado quita de la placa justo lo que mide el logo en relieve
    assert sin - calado["placa"]["area_mm2"] == pytest.approx(relieve["logo_1"]["area_mm2"], rel=1e-4)
    assert relieve["placa"]["area_mm2"] == pytest.approx(sin)
    assert relieve["logo_1"]["alto_mm"] == pytest.approx(60, abs=0.01)  # alto_logo por defecto


def test_el_logo_se_achica_si_no_entra_a_lo_ancho():
    logo = _despiece("letrero", {**LOGO, "agujeros": "0", "logo": "relieve", "ancho": 100, "alto": 300, "alto_logo": 200})
    assert logo["logo_1"]["ancho_mm"] <= 100 - 2 * 5 + 1e-6


def test_tareco_con_canal_es_una_lamina_con_cinco_dobleces():
    d = obtener("tareco").disenar({"con_canal": True})
    (pieza,) = d.piezas
    assert len(pieza.dobleces) == 5
    sin = _despiece("tareco", {})["lamina"]["alto_mm"]
    con = _despiece("tareco", {"con_canal": True})["lamina"]["alto_mm"]
    assert con > sin  # la lámina se alarga con la repisa y la ceja de cada lado


@pytest.mark.parametrize(
    "codigo, parametros, campo",
    [
        ("letrero", {"texto": "", "logo": "grabado", "contorno": "simbolo"}, "contorno"),
        ("letrero", {**LOGO, "logo": "relieve", "ancho": 600, "alto_logo": 400}, "alto_logo"),
        ("tareco", {"con_canal": True, "construccion": "cortada"}, "con_canal"),
        ("tareco", {"con_canal": True, "con_base": True}, "con_base"),
        ("tareco", {"con_canal": True, "angulo": 85, "ancho_canal": 40}, "ancho_canal"),
    ],
)
def test_parametros_invalidos(codigo, parametros, campo):
    with pytest.raises(ErrorParametros) as e:
        obtener(codigo).disenar(parametros)
    assert campo in {x["campo"] for x in e.value.errores}
