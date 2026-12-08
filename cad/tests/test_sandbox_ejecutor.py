"""
El sandbox ejecuta diseños válidos y contiene los que no lo son.

Cada prueba lanza un proceso hijo real (unos segundos por la importación de
build123d), así que las pruebas comparten resultados cuando pueden.
"""

from __future__ import annotations

import base64
import os
import subprocess
import sys
import textwrap
from functools import lru_cache
from math import pi

import pytest
from build123d import GeomType, Plane

from motor.exportar import leer_json_glb
from sandbox.diseno import rectangulo_redondeado, ubicar_vertical
from sandbox.ejecutor import Limites, ejecutar
from sandbox.render import leer_mallas

from conftest import leer_dxf

#: Soporte de teléfono en L: base con ranura y respaldo con pestaña que encaja.
SOPORTE = textwrap.dedent(
    """
    from diseno import pieza, rectangulo, poligono, con_agujeros, ranura, ubicar, linea

    e = 3
    ancho = 80
    fondo = 100
    alto = 110
    pestana = 50
    y_ranura = 30

    x_pestana = (ancho - pestana) / 2
    base = con_agujeros(rectangulo(ancho, fondo), [ranura(x_pestana, y_ranura, pestana, e)])
    respaldo = poligono([
        (0, e), (x_pestana, e), (x_pestana, 0), (x_pestana + pestana, 0),
        (x_pestana + pestana, e), (ancho, e), (ancho, alto), (0, alto),
    ])

    piezas = [
        pieza("base", "Base", base, e, [ubicar((0, 0, 0), (1, 0, 0), (0, 0, 1))],
              grabado=[linea(10, 80, 70, 80)]),
        pieza("respaldo", "Respaldo", respaldo, e,
              [ubicar((0, y_ranura + e, 0), (1, 0, 0), (0, -1, 0))]),
    ]
    nombre = "Soporte de teléfono"
    print("listo")
    """
)

RAPIDO = Limites(tiempo_s=20, cpu_s=15, memoria_mb=3072, archivo_mb=64)


@lru_cache(maxsize=None)
def _ejecutar(codigo: str, modo: str = "generar"):
    return ejecutar(codigo, modo, limites=RAPIDO)


def test_accesorios_en_glb_y_fuera_del_despiece():
    codigo = SOPORTE + """
from build123d import Box, Pos
from diseno import accesorio
for x in (15, 65):
    accesorio("B-01", "Bisagra", Pos(x, 30, 5) * Box(10, 8, 4))
"""
    r = _ejecutar(codigo)
    assert r.ok, r.datos
    assert r.datos["accesorios"] == [{"codigo": "B-01", "nombre": "Bisagra", "cantidad": 2}]
    assert [p["id"] for p in r.datos["piezas"]] == ["base", "respaldo"]
    binario = base64.b64decode(r.datos["glb_base64"])
    mallas = leer_mallas(binario)
    assert [color for _, color in mallas].count((245, 158, 11)) == 2
    glb = leer_json_glb(binario)
    herrajes = [n for n in glb["nodes"] if n["extras"].get("accesorio") == "B-01"]
    assert len(herrajes) == 2
    for nodo in herrajes:
        material = glb["meshes"][nodo["mesh"]]["primitives"][0]["material"]
        assert glb["materials"][material]["name"] == "accesorio"


def test_diseno_valido_ida_y_vuelta():
    r = _ejecutar(SOPORTE)
    assert r.ok, r.datos
    d = r.datos
    assert d["nombre"] == "Soporte de teléfono"
    assert d["dimensiones"] == {"x": 80.0, "y": 100.0, "z": 110.0}
    ids = [p["id"] for p in d["piezas"]]
    assert ids == ["base", "respaldo"]
    assert all(p["espesor_mm"] == 3.0 for p in d["piezas"])
    # La pestaña encaja en la ranura: no hay interferencias.
    assert not [v for v in d["validaciones"] if v["nivel"] == "error"], d["validaciones"]
    gltf = leer_json_glb(base64.b64decode(d["glb_base64"]))
    assert sorted(n["name"] for n in gltf["nodes"]) == ["base", "respaldo"]
    assert d["salida"] == "listo\n"


def test_dxf_y_step():
    r = _ejecutar(SOPORTE, "dxf")
    assert r.ok and r.binario
    doc = leer_dxf(r.binario)
    capas = {e.dxf.layer for e in doc.modelspace()}
    assert capas == {"CORTE", "GRABADO"}
    r = _ejecutar(SOPORTE, "step")
    assert r.ok and r.binario.startswith(b"ISO-10303-21")


def test_error_de_ejecucion_con_linea_y_traza():
    r = _ejecutar("from diseno import rectangulo\nx = 1\ny = rectangulo(10, 10) / 0\n")
    assert not r.ok
    assert r.error["tipo"] == "ejecucion"
    assert r.error["linea"] == 3
    assert "diseno_libre.py" in r.error["traza"]


def test_contrato_sin_piezas():
    r = _ejecutar("x = 1\n")
    assert not r.ok and r.error["tipo"] == "contrato"
    r = _ejecutar("from build123d import Box\npiezas = [Box(1, 1, 1)]\n")
    assert not r.ok and r.error["tipo"] == "contrato"


def test_prohibido_no_llega_a_ejecutarse():
    r = ejecutar("import os\nos.system('touch /tmp/pwned')\n", limites=RAPIDO)
    assert not r.ok and r.error["tipo"] == "prohibido" and r.error["linea"] == 1


def test_bucle_infinito_se_mata_por_tiempo():
    r = ejecutar("while True:\n    pass\n", limites=Limites(tiempo_s=6, cpu_s=60, memoria_mb=3072, archivo_mb=8))
    assert not r.ok and r.error["tipo"] == "tiempo"


def test_bucle_infinito_se_corta_por_cpu():
    r = ejecutar("x = 0\nwhile True:\n    x += 1\n", limites=Limites(tiempo_s=60, cpu_s=6, memoria_mb=3072, archivo_mb=8))
    assert not r.ok and r.error["tipo"] == "tiempo"


def test_bomba_de_memoria_contenida():
    r = ejecutar("x = [0] * (10 ** 10)\n", limites=RAPIDO)
    assert not r.ok and r.error["tipo"] == "memoria", r.datos
    r = ejecutar("x = 'a' * (8 * 10 ** 9)\n", limites=RAPIDO)
    assert not r.ok and r.error["tipo"] == "memoria", r.datos


def test_build123d_filtrado_sin_es_de_archivos():
    # Aunque se esquive el nombre, el módulo expuesto no tiene E/S de archivos ni módulos.
    codigo = textwrap.dedent(
        """
        import build123d
        nombres = [n for n in list(build123d.__all__)]
        """
    )
    r = ejecutar(codigo, limites=RAPIDO)  # `__all__` tiene guion bajo: lo frena el AST
    assert not r.ok and r.error["tipo"] == "prohibido"
    r = ejecutar("from build123d import *\nx = Mesher\n", limites=RAPIDO)
    assert not r.ok and r.error["tipo"] == "prohibido"
    r = ejecutar("from build123d import *\nx = BRepTools\n", limites=RAPIDO)
    assert not r.ok and r.error["tipo"] == "ejecucion" and "BRepTools" in r.error["mensaje"]
    r = ejecutar("from build123d import *\nx = ezdxf\n", limites=RAPIDO)
    assert not r.ok and r.error["tipo"] == "ejecucion"


def test_leer_archivos_fuera_del_sandbox_falla():
    # `Text` con una ruta de fuente arbitraria la frena el AST; un intento sin AST lo frena el gancho.
    r = ejecutar("from build123d import Text\nx = Text('a', 5, font_path='/etc/passwd')\n", limites=RAPIDO)
    assert not r.ok and r.error["tipo"] == "prohibido"


def test_directorio_temporal_borrado():
    import tempfile

    raiz = tempfile.gettempdir()
    antes = {n for n in os.listdir(raiz) if n.startswith("cad-libre-")}
    r = ejecutar(SOPORTE.replace('print("listo")', "print(len(piezas))"), limites=RAPIDO)
    assert r.ok
    despues = {n for n in os.listdir(raiz) if n.startswith("cad-libre-")}
    assert despues <= antes


def _con_gancho(cuerpo: str) -> subprocess.CompletedProcess:
    """Ejecuta `cuerpo` en un Python aparte con el gancho de auditoría del trabajador instalado."""
    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    programa = textwrap.dedent(
        f"""
        import os, sys, tempfile
        sys.path.insert(0, {raiz!r})
        sys.path.insert(0, {os.path.join(raiz, "sandbox")!r})
        from trabajador import _instalar_gancho
        d = tempfile.mkdtemp()
        os.chdir(d)
        _instalar_gancho(os.path.realpath(d))
        """
    ) + textwrap.dedent(cuerpo)
    return subprocess.run([sys.executable, "-I", "-c", programa], capture_output=True, text=True, timeout=60)


@pytest.mark.parametrize(
    "cuerpo",
    [
        "import socket\ns = socket.socket()\ns.connect(('1.1.1.1', 80))\n",
        "import subprocess\nsubprocess.run(['true'])\n",
        "os.system('true')\n",
        "os.fork()\n",
        "open('/etc/passwd').read()\n",
        "open('/tmp/fuera-del-sandbox.txt', 'w')\n",
        "import ctypes\nctypes.CDLL(None)\n",
    ],
    ids=["red", "subproceso", "system", "fork", "leer", "escribir", "ctypes"],
)
def test_gancho_de_auditoria_bloquea(cuerpo):
    r = _con_gancho(cuerpo)
    assert r.returncode != 0
    assert "PermissionError" in r.stderr, r.stderr


def test_gancho_permite_escribir_en_el_temporal():
    r = _con_gancho("open('x.txt', 'w').write('ok')\nprint(open('x.txt').read())\n")
    assert r.returncode == 0, r.stderr
    assert r.stdout.strip() == "ok"


def test_entorno_hijo_con_carpeta_de_usuario(tmp_path):
    """Sin HOME/USERPROFILE, `Path.home()` falla en Windows al importar ezdxf."""
    from sandbox.ejecutor import _entorno_hijo

    entorno = _entorno_hijo(str(tmp_path))
    for clave in ("HOME", "USERPROFILE", "TMP", "TEMP"):
        assert entorno[clave] == str(tmp_path)
    assert not {"PATH", "CAD_API_KEY", "CAD_SANDBOX_API_KEY"} & entorno.keys()
    salida = subprocess.run(
        [sys.executable, "-c", "from pathlib import Path; print(Path.home())"],
        env=entorno,
        capture_output=True,
        text=True,
        check=True,
    )
    assert salida.stdout.strip() == str(tmp_path)


# --------------------------------------------------------------------------
# Vitrina tipo C sin base (caso real): Sketch como contorno, medidas y piezas sueltas
# --------------------------------------------------------------------------

def _vitrina(separar: float = 0, medidas: str = "(1230, 130, 350)") -> str:
    return textwrap.dedent(
        f"""
        from build123d import RectangleRounded
        from diseno import pieza, rectangulo, ubicar

        e = 9.8
        L, P, A = 1230, 130, 350
        h = A - e
        tapa = RectangleRounded(L, P, 10)  # Sketch centrado: pieza() lo acepta igual
        piezas = [
            pieza("tapa", "Tapa", tapa, e, [ubicar((L / 2, P / 2, h), (1, 0, 0), (0, 0, 1))]),
            pieza("frente", "Frente", rectangulo(L, h), e, [ubicar((0, e - {separar}, 0), (1, 0, 0), (0, -1, 0))]),
            pieza("trasera", "Trasera", rectangulo(L, h), e, [ubicar((0, P, 0), (1, 0, 0), (0, -1, 0))]),
            pieza("lateral", "Lateral", rectangulo(P - 2 * e, h), e, [  # entre frente y trasera
                ubicar((0, e, 0), (0, 1, 0), (1, 0, 0)),
                ubicar((L - e, e, 0), (0, 1, 0), (1, 0, 0)),
            ]),
        ]
        medidas = {medidas}
        """
    )


def _codigos(r) -> set[str]:
    return {v["codigo"] for v in r.datos.get("validaciones", []) if v["nivel"] == "error"}


def test_vitrina_armada_sin_errores():
    r = _ejecutar(_vitrina())
    assert r.ok, r.datos
    assert r.datos["dimensiones"] == {"x": 1230.0, "y": 130.0, "z": 350.0}
    assert _codigos(r) == set()


def test_vitrina_con_medidas_mal_leidas_da_error():
    r = _ejecutar(_vitrina(medidas="(230, 130, 350)"))
    assert r.ok, r.datos
    assert "dimensiones_no_coinciden" in _codigos(r)


def test_vitrina_con_pieza_separada_da_error():
    r = _ejecutar(_vitrina(separar=40))
    assert r.ok, r.datos
    assert "piezas_sueltas" in _codigos(r)


def test_rectangulo_redondeado_arcos_convexos_solo_arriba():
    cara = rectangulo_redondeado(80, 50, 10, ("superior_izquierda", "superior_derecha"), x=7, y=11)
    arcos = [arista for arista in cara.edges() if arista.geom_type == GeomType.CIRCLE]
    centros = sorted((round(arco.arc_center.X, 6), round(arco.arc_center.Y, 6)) for arco in arcos)
    assert centros == [(17, 51), (77, 51)]
    assert [arco.radius for arco in arcos] == pytest.approx([10, 10])
    # Cada esquina pierde el cuadrado de 10 × 10 menos un cuarto de círculo.
    assert cara.area == pytest.approx(80 * 50 - 2 * 10**2 * (1 - pi / 4))


def test_rectangulo_redondeado_rechaza_un_radio_que_no_cabe():
    with pytest.raises(ValueError, match="mitad del lado menor"):
        rectangulo_redondeado(80, 50, 26, ("superior_izquierda", "superior_derecha"))


@pytest.mark.parametrize(
    "direccion, punto_armado",
    [((0, 2, 0), (12, 24, 35)), ((0, -3, 0), (8, 16, 35))],
)
def test_ubicar_vertical_conserva_el_alto_en_direcciones_opuestas(direccion, punto_armado):
    plano = Plane(ubicar_vertical((10, 20, 30), direccion))
    assert tuple(plano.from_local_coords((4, 5, 2))) == pytest.approx(punto_armado)


def test_sandbox_arma_tres_paneles_verticales_con_esquinas_seleccionadas():
    codigo = textwrap.dedent(
        """
        from build123d import GeomType
        from diseno import pieza, rectangulo_redondeado, ubicar_vertical

        largo, fondo, alto, espesor = 1230, 250, 350, 9.8
        frente = rectangulo_redondeado(largo, alto, 10, ("superior_izquierda", "superior_derecha"))
        lateral = rectangulo_redondeado(fondo - espesor, alto, 10, ("superior_derecha",))
        ubicaciones_laterales = [
            ubicar_vertical((0, espesor, 0), (0, 1, 0)),
            ubicar_vertical((largo - espesor, espesor, 0), (0, 1, 0)),
        ]
        piezas = [
            pieza("frente", "Frente", frente, espesor, [ubicar_vertical((0, espesor, 0), (1, 0, 0))]),
            pieza("lateral", "Lateral", lateral, espesor, ubicaciones_laterales),
        ]
        medidas = (largo, fondo, alto)

        for ubicacion in ubicaciones_laterales:
            arcos = [arista for arista in lateral.moved(ubicacion).edges() if arista.geom_type == GeomType.CIRCLE]
            assert len(arcos) == 1
            caja = arcos[0].bounding_box()
            print(round(caja.min.X, 3), round(caja.min.Y, 3), round(caja.max.Y, 3),
                  round(caja.min.Z, 3), round(caja.max.Z, 3))
        """
    )
    r = _ejecutar(codigo)
    assert r.ok, r.datos
    assert r.datos["dimensiones"] == {"x": 1230, "y": 250, "z": 350}
    assert _codigos(r) == set()
    assert [pieza["cantidad"] for pieza in r.datos["piezas"]] == [1, 2]
    assert [tuple(map(float, linea.split())) for linea in r.datos["salida"].splitlines()] == [
        (0, 240, 250, 340, 350),
        (1220.2, 240, 250, 340, 350),
    ]
