"""La plantilla «logo»: logo corpóreo a partir de un contorno sacado del plano."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from motor.api import app
from motor.plantillas import describir, obtener
from motor.plantillas.base import ErrorParametros
from motor.validacion import validar

from conftest import leer_dxf

# «)(»: dos medias lunas de 180 × 430 mm con un hueco de 40 mm entre ellas (400 de ancho).
PARENTESIS = {
    "ancho_mm": 400,
    "alto_mm": 430,
    "trazos": [
        "M 0 0 L 180 0 C 120 100 120 330 180 430 L 0 430 C 60 330 60 100 0 0 Z",
        "M 220 0 L 400 0 C 340 100 340 330 400 430 L 220 430 C 280 330 280 100 220 0 Z",
    ],
}

# Un anillo: cuadrado de 200 con un hueco de 100 (la «o» de un logo).
ANILLO = {
    "ancho_mm": 200,
    "alto_mm": 200,
    "trazos": ["M 0 0 L 200 0 L 200 200 L 0 200 Z", "M 50 50 L 150 50 L 150 150 L 50 150 Z"],
}


def logo(datos: dict, **parametros):
    return obtener("logo").disenar({"contorno": "id-del-contorno", "contorno_datos": json.dumps(datos), **parametros})


def test_el_parentesis_da_tres_piezas_por_forma():
    d = logo(PARENTESIS)
    assert [p.id for p in d.piezas] == ["frontal_1", "lateral_1", "fondo_1", "frontal_2", "lateral_2", "fondo_2"]
    assert d.dimensiones() == {"x": 400.0, "y": 430.0, "z": 12 + 50 + 3}
    frontal = d.piezas[0]
    assert frontal.espesor_mm == 3 and frontal.ancho_mm == pytest.approx(180, abs=0.01)
    fondo = d.piezas[2]
    assert fondo.espesor_mm == 12
    assert not [v for v in validar(d) if v["nivel"] == "error"]


def test_la_tira_lateral_es_plana_y_mide_el_perimetro():
    d = logo(PARENTESIS, profundidad=80, espesor_lateral=2)
    frontal, lateral = d.piezas[0], d.piezas[1]
    perimetro = frontal.contorno.outer_wire().length
    # Plana: un rectángulo perímetro × profundidad, que es lo que se corta y se cobra.
    assert lateral.ancho_mm == pytest.approx(perimetro, abs=0.01)
    assert lateral.alto_mm == pytest.approx(80)
    assert lateral.espesor_mm == 2
    assert f"{perimetro:.0f} mm" in lateral.nombre
    # Armada: una pared de 2 mm por dentro del borde, de 80 de alto.
    pared = next(i.solido for i in d.instancias if i.nombre == "lateral_1")
    assert pared.volume == pytest.approx(perimetro * 2 * 80, rel=0.05)
    caja = pared.bounding_box()
    assert caja.min.Z == pytest.approx(12) and caja.max.Z == pytest.approx(92)


def test_sin_fondo():
    d = logo(PARENTESIS, con_fondo=False)
    assert [p.id for p in d.piezas] == ["frontal_1", "lateral_1", "frontal_2", "lateral_2"]
    assert d.dimensiones()["z"] == 53


def test_un_agujero_lleva_su_propia_pared():
    d = logo(ANILLO, espesor_lateral=3, profundidad=40)
    (frontal, lateral, _fondo) = d.piezas
    assert len(frontal.contorno.inner_wires()) == 1
    # La tira cubre el borde de afuera y el del agujero.
    assert lateral.ancho_mm == pytest.approx(800 + 400, abs=0.01)
    pared = next(i.solido for i in d.instancias if i.nombre == "lateral_1")
    assert pared.volume == pytest.approx((200 * 200 - 194 * 194 + 106 * 106 - 100 * 100) * 40, rel=0.02)


def test_los_datos_no_salen_en_el_esquema_ni_en_los_parametros():
    props = describir(obtener("logo"))["esquema"]["properties"]
    assert "contorno_datos" not in props
    assert props["contorno"]["type"] == "string"
    d = logo(PARENTESIS)
    normalizados = d.parametros_normalizados()
    assert "contorno_datos" not in normalizados
    assert normalizados["contorno"] == "id-del-contorno"


def test_sin_datos_pide_volver_a_extraerlo():
    with pytest.raises(ErrorParametros) as e:
        obtener("logo").disenar({"contorno": "simbolo"})
    (error,) = e.value.errores
    assert error["campo"] == "contorno" and "extraer_contorno_pdf" in error["mensaje"]


@pytest.mark.parametrize(
    "datos",
    [
        "no es json",
        json.dumps({"ancho_mm": 10, "alto_mm": 10, "trazos": []}),
        json.dumps({"ancho_mm": 10, "alto_mm": 10, "trazos": ["M 0 0 L 10 0 C 1 2"]}),
    ],
)
def test_datos_malos(datos):
    with pytest.raises(ErrorParametros) as e:
        obtener("logo").disenar({"contorno": "x", "contorno_datos": datos})
    assert e.value.errores[0]["campo"] == "contorno"


def test_una_forma_angosta_no_admite_una_tira_gruesa():
    tira = {"ancho_mm": 300, "alto_mm": 6, "trazos": ["M 0 0 L 300 0 L 300 6 L 0 6 Z"]}
    with pytest.raises(ErrorParametros) as e:
        logo(tira, espesor_lateral=4)
    assert e.value.errores[0]["campo"] == "espesor_lateral"


def test_una_tira_mas_larga_que_la_plancha_avisa():
    grande = {"ancho_mm": 1000, "alto_mm": 800, "trazos": ["M 0 0 L 1000 0 L 1000 800 L 0 800 Z"]}
    avisos = [v for v in validar(logo(grande)) if v["codigo"] == "tira_larga"]
    assert avisos and avisos[0]["pieza"] == "lateral_1"


def test_espesor_propio_de_la_tira():
    d = logo(PARENTESIS, **{"espesor@lateral_2": 5})
    lateral = next(i for i in d.instancias if i.nombre == "lateral_2")
    assert lateral.pieza.espesor_mm == 5
    # Sigue entre el fondo y el frontal: la tira crece hacia dentro, no hacia arriba.
    caja = lateral.solido.bounding_box()
    assert caja.min.Z == pytest.approx(12) and caja.max.Z == pytest.approx(62)
    assert not [v for v in validar(d) if v["codigo"] == "interferencia"]


cliente = TestClient(app, raise_server_exceptions=False)


def test_por_la_api(sin_clave):
    cuerpo = {"plantilla": "logo", "parametros": {"contorno": "abc", "contorno_datos": json.dumps(PARENTESIS)}}
    r = cliente.post("/generar", json=cuerpo)
    assert r.status_code == 200, r.text
    d = r.json()
    assert "contorno_datos" not in d["parametros"]
    assert len(d["piezas"]) == 6

    r = cliente.post("/dxf", json=cuerpo)
    assert r.status_code == 200, r.text
    assert leer_dxf(r.content)

    r = cliente.post("/generar", json={"plantilla": "logo", "parametros": {"contorno": "abc"}})
    assert r.status_code == 422
    assert r.json()["detail"]["errores"][0]["campo"] == "contorno"


# --- Frontal por partes y logos dibujados con líneas ---------------------------------------------

# Un círculo de franjas: un cuadrado de 300 con dos líneas verticales que lo parten en tres franjas,
# una letra rellena en la del medio y una marca suelta afuera. Todo con líneas abiertas.
FRANJAS = {
    "ancho_mm": 300,
    "alto_mm": 300,
    "trazos": [
        "M 0 0 L 300 0 L 300 300",
        "M 300 300 L 0 300 L 0 0",
        "M 100 0 L 100 300",
        "M 200 0 L 200 300",
        "M 130 100 L 170 100 L 170 200 L 130 200 Z",
        "M -40 -40 L -20 -40",
    ],
}


def test_por_partes_da_una_pieza_por_zona_y_las_paredes_siguen_el_borde():
    d = logo(FRANJAS, frontal="por_partes")
    ids = [p.id for p in d.piezas]
    assert ids == ["frontal_1_1", "frontal_1_2", "frontal_1_3", "frontal_1_4", "lateral_1", "fondo_1"]
    frontales = [p for p in d.piezas if p.id.startswith("frontal_")]
    # El mosaico llena el cuadrado: 3 franjas de 100 × 300, la del medio con el hueco de la letra, y la letra.
    assert sum(p.contorno.area for p in frontales) == pytest.approx(300 * 300, rel=1e-6)
    assert sorted(round(p.contorno.area) for p in frontales) == [4000, 26000, 30000, 30000]
    # Cada zona dice dónde está, para ponerle su color.
    assert all("zona" in p.nombre and "centro en x" in p.nombre for p in frontales)
    # La tira lateral y el fondo son del borde de afuera (sin el hueco de la letra).
    lateral = next(p for p in d.piezas if p.id == "lateral_1")
    assert lateral.ancho_mm == pytest.approx(1200, abs=0.1)
    fondo = next(p for p in d.piezas if p.id == "fondo_1")
    assert fondo.contorno.area == pytest.approx(90000, rel=1e-6) and not fondo.contorno.inner_wires()
    # Todas las zonas van a la misma altura, sin encimarse.
    validaciones = validar(d)
    assert not [v for v in validaciones if v["nivel"] == "error"]
    sueltas = [v for v in validaciones if v["codigo"] == "lineas_sueltas"]
    assert sueltas and sueltas[0]["mensaje"].startswith("1 línea")


def test_entero_con_lineas_da_un_frontal_con_la_silueta():
    d = logo(FRANJAS)
    assert [p.id for p in d.piezas] == ["frontal_1", "lateral_1", "fondo_1"]
    assert d.piezas[0].contorno.area == pytest.approx(90000, rel=1e-6)
    assert d.dimensiones() == {"x": 300.0, "y": 300.0, "z": 12 + 50 + 3}


def test_por_partes_con_un_logo_de_rellenos_tambien_es_mosaico():
    # El anillo: por partes, el hueco de la «o» es una pieza más del frente (no un agujero).
    d = logo(ANILLO, frontal="por_partes")
    frontales = [p for p in d.piezas if p.id.startswith("frontal_")]
    assert sorted(round(p.contorno.area) for p in frontales) == [10000, 30000]
    assert next(p for p in d.piezas if p.id == "lateral_1").ancho_mm == pytest.approx(800, abs=0.01)


def test_por_partes_y_por_la_api_con_dxf(sin_clave):
    cuerpo = {
        "plantilla": "logo",
        "parametros": {"contorno": "abc", "contorno_datos": json.dumps(FRANJAS), "frontal": "por_partes"},
    }
    r = cliente.post("/generar", json=cuerpo)
    assert r.status_code == 200, r.text
    assert len(r.json()["piezas"]) == 6
    r = cliente.post("/dxf", json=cuerpo)
    assert r.status_code == 200, r.text
    assert leer_dxf(r.content)


def test_lineas_que_no_cierran_nada_son_un_error_del_contorno():
    datos = {"ancho_mm": 100, "alto_mm": 10, "trazos": ["M 0 0 L 100 0", "M 0 10 L 100 10"]}
    with pytest.raises(ErrorParametros) as e:
        logo(datos)
    (error,) = e.value.errores
    assert error["campo"] == "contorno" and "no encierran ninguna zona" in error["mensaje"]
