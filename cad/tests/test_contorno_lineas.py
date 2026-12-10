"""Contornos dibujados con líneas (sin relleno): zonas, silueta y líneas sueltas."""

from __future__ import annotations

import pytest

from motor.plantillas.contorno import ContornoInvalido, caras_de_trazos, particion_de_trazos, subtrazados_de

# Un globo de 900 de ancho dibujado SOLO con líneas abiertas, como el de un plano: dos arcos, una base
# que se pasa 2 mm por cada lado, la visera, dos costillas que llegan al arco, una que no llega (suelta
# por arriba), las marcas de esquina de una cota y una letra rellena.
GLOBO = [
    "M 0 100 C 0 500 250 780 450 780",
    "M 450 780 C 650 780 900 500 900 100",
    "M -2 100 L 902 100",
    "M 0 100 C 100 60 800 60 900 100",
    "M 300 100 C 300 500 400 760 450 780",
    "M 600 100 C 600 500 500 760 450 780",
    "M 450 100 L 450 700",
    "M -60 -60 L -30 -60 M -60 -60 L -60 -30",
    "M 380 200 L 420 200 L 420 300 L 380 300 Z",
]


def test_una_linea_sin_z_queda_abierta_y_una_que_vuelve_se_cierra():
    (abierta,) = subtrazados_de("M 0 0 L 10 0 L 10 10")
    assert not abierta.cerrado
    (vuelve,) = subtrazados_de("M 0 0 L 10 0 L 10 10 L 0 0")
    assert vuelve.cerrado
    a, b = subtrazados_de("M 0 0 L 10 0 L 10 10 Z M 20 0 L 30 0")
    assert a.cerrado and not b.cerrado


def test_el_globo_de_lineas_da_su_silueta_y_sus_zonas():
    p = particion_de_trazos(GLOBO)
    (silueta,) = p.siluetas
    caja = silueta.bounding_box()
    # De la visera (y ≈ 70) al tope del arco (780); la base que se pasa no agranda la silueta.
    assert caja.size.X == pytest.approx(900, abs=0.5)
    assert caja.min.Y == pytest.approx(70, abs=0.5) and caja.max.Y == pytest.approx(780, abs=0.5)
    assert not silueta.inner_wires()
    # Tres franjas (la costilla que no llega no parte la del medio), la letra y la visera.
    (zonas,) = p.zonas
    assert len(zonas) == 5
    # Las zonas llenan la silueta: es un mosaico, sin huecos ni encimadas.
    assert sum(z.area for z in zonas) == pytest.approx(silueta.area, rel=1e-6)
    # La costilla que no llega y las dos marcas de esquina no cierran nada.
    assert p.lineas_sueltas == 3


def test_caras_de_trazos_con_lineas_da_la_silueta():
    (cara,) = caras_de_trazos(GLOBO)
    assert cara.area == pytest.approx(particion_de_trazos(GLOBO).siluetas[0].area)


def test_lo_que_cerraba_a_la_fuerza_la_extraccion_vieja_ya_no_rompe():
    # Antes cada línea abierta salía con «Z»: una línea recta ida y vuelta, sin área (TopoDS::Face).
    viejo = [t if t.endswith("Z") else t.replace(" M", " Z M") + " Z" for t in GLOBO]
    (cara,) = caras_de_trazos(viejo)
    assert cara.area == pytest.approx(particion_de_trazos(GLOBO).siluetas[0].area, rel=1e-6)


def test_lineas_que_casi_se_tocan_cuentan_como_unidas():
    # Un cuadrado de 100 cuyo último lado se queda a 0.03 mm del primero.
    trazos = ["M 0 0 L 100 0 L 100 100 L 0 100", "M 0 100 L 0 0.03"]
    (zonas,) = particion_de_trazos(trazos).zonas
    assert len(zonas) == 1 and zonas[0].area == pytest.approx(10000, rel=1e-3)


def test_dos_figuras_separadas_dan_dos_siluetas_de_izquierda_a_derecha():
    trazos = ["M 200 0 L 300 0 L 300 100", "M 300 100 L 200 100 L 200 0", "M 0 0 L 50 0 L 50 50 L 0 50 L 0 0"]
    p = particion_de_trazos(trazos)
    assert [round(s.area) for s in p.siluetas] == [2500, 10000]


def test_lineas_que_no_encierran_nada_lo_explican():
    with pytest.raises(ContornoInvalido, match="no encierran ninguna zona"):
        caras_de_trazos(["M 0 0 L 100 0", "M 0 10 L 100 10"])


def test_un_logo_de_rellenos_sigue_como_siempre():
    # La «o»: el hueco de adentro sigue siendo un agujero (sin líneas abiertas no se parte nada).
    (cara,) = caras_de_trazos(["M 0 0 L 200 0 L 200 200 L 0 200 Z", "M 50 50 L 150 50 L 150 150 L 50 150 Z"])
    assert len(cara.inner_wires()) == 1
