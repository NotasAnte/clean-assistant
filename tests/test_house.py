"""La casa en 3D: se valida, se guarda por mapa, y entra en la exportación y en las copias."""
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import asyncio, json, tempfile
D = tempfile.mkdtemp()
os.chdir(D)
os.environ.update(DATA_DIR=D, CONGA_MODE="mock", CONGA_BACKEND="new", MQTT_HOST="")
from backend import app as A
from backend.house import HouseStore, clean
c, run = A.ctx, asyncio.run

CASA = {"paredes": {"angulo": .07, "polis": [{"id": 10, "n": 0, "p": [[0, 0], [3, 0], [3, 2], [0, 2]]}],
                    "puertas": [{"t": "puerta", "a": [1, 0], "b": [1.74, 0], "h": [1, .7]}, {"t": "ventana", "a": [0, 1], "b": [0, 2], "h": None}]},
        "suelo": "granito", "sillas_arriba": True, "habitaciones": {"10": "Cocina"},
        "muebles": [{"tipo": "mesa", "x": 1, "y": 1, "giro": 1.57, "w": 2.46, "d": .635, "color": "#7a4428", "pared": True, "movil": True, "raro": 1}]}

# --- validación
ok = clean(CASA)
assert "raro" not in ok["muebles"][0] and ok["muebles"][0]["pared"] is True and ok["muebles"][0]["movil"] is True and len(ok["paredes"]["puertas"]) == 2
assert clean(ok) == ok, "limpiar dos veces no cambia nada"
assert clean({})["muebles"] == [] and clean({})["paredes"] is None


def mal(**k):
    try:
        clean({**CASA, **k})
    except ValueError:
        return True
    return False


m = CASA["muebles"][0]
for k in ({"muebles": [{**m, "x": float("nan")}]}, {"muebles": [{**m, "w": 0}]}, {"muebles": [{**m, "x": "1"}]}, {"muebles": [{**m, "tipo": "<b>"}]},
          {"muebles": [{**m, "color": "red;}"}]}, {"muebles": [m] * 401}, {"muebles": {}}, {"suelo": "x"}, {"paredes": []}, {"paredes": {"angulo": 0, "polis": []}},
          {"paredes": {"angulo": 0, "polis": [{"id": 1, "p": [[0, 0], [1, 1]]}]}}, {"habitaciones": {"a": "b"}}, {"habitaciones": [1]},
          {"paredes": {**CASA["paredes"], "puertas": [{"t": "otra", "a": [0, 0], "b": [1, 0]}]}}):
    assert mal(**k), k
for x in (5, "x", [1]):
    try:
        clean(x)
        assert False, x
    except ValueError:
        pass
print("OK solo entra lo conocido y dentro de límites")

# --- guardar, por mapa
c.robot.state.map_head_id = 7
assert A.get_house() == {"mapid": 7, "house": None}
assert run(A.save_house({"mapid": 7, "house": CASA}))["ok"] and A.get_house()["house"] == ok
assert not run(A.save_house({"mapid": 8, "house": None}))["ok"], "el mapa activo cambió: no se guarda"
assert not run(A.save_house({"mapid": 7, "house": {"muebles": 3}}))["ok"] and A.get_house()["house"] == ok
c.robot.state.map_head_id = 8
assert A.get_house()["house"] is None, "cada mapa tiene su casa"
c.robot.state.map_head_id = 7
assert HouseStore(os.path.join(D, "house.json")).get(7) == ok, "se conserva al reiniciar"
print("OK una casa por mapa")

# --- exportación general, importación y copias
e = json.loads(json.dumps(A.config_export()))
assert e["houses"] == {"7": ok}
assert run(A.save_house({"mapid": 7, "house": None, "backup": True}))["ok"] and A.get_house()["house"] is None
assert "houses" not in A.config_export(), "sin casa, la exportación es la de siempre"
b = c.backups.list()[0]["name"]
assert run(A.restore_backup({"name": b}))["ok"] and A.get_house()["house"] == ok, "la copia de antes de vaciar la recupera"
run(A.config_import({"clean_assistant_export": 1}))
assert A.get_house()["house"] == ok, "un archivo antiguo, sin casas, no las toca"
run(A.config_import({"clean_assistant_export": 1, "houses": {"7": CASA, "9": {"muebles": 1}, "x": CASA}}))
assert c.houses.houses == {"7": ok}, "las que no valen se descartan"
print("OK exportar, importar y copias")
