"""«Toda la casa» en la gen. legacy: manda la doble pasada elegida y, al volver a la base, limpia las zonas
guardadas de tipo «clean» (sitios que el robot ve pero no registra como habitación)."""
import asyncio, base64, os, sys, tempfile, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
D = tempfile.mkdtemp(); os.chdir(D)
os.environ.update(DATA_DIR=D, CONGA_MODE="mock", CONGA_BACKEND="legacy", MQTT_HOST="")
from backend import app as A
from conga_core import commands as cmd
from conga_core.config import RobotConfig
from conga_core.legacy import robot as LR

r = LR.LegacyRobot(RobotConfig()); r.log = lambda *a, **k: None
sent = []
r._send = lambda op, f: (sent.append((op, f)), {"result": 0})[1]
r._send_recv = lambda op, f, rsp, *a, **k: sent.append((op, f))
r._in_background = lambda fn, *a: (fn(*a), {"result": 0})[1]
r._wait_for = lambda *a: None
r._lmap = {"head": {"map_head_id": 77}, "plans": [], "walls": {}, "rooms": [{"id": 10, "name": "Cocina"}]}
r.map = {"rooms": [{"id": 10, "name": "Cocina", "named": True}], "world": {"res": 0.05},
         "cells_b64": base64.b64encode(bytes([10]) * 2000 + bytes([60]) * 2000 + bytes([2]) * 900).decode()}   # 10 m²
r.state.map_head_id = 77; r.state.state = "docked"; r.state.battery = 90
A.LEGACY = True; A.ctx.robot = r; A._active_map = lambda: 77; A._map_head_id = lambda: 77
r.twice_provider = lambda: A.ctx.mqtt.prefs.get("twice")
A.AFTER_ALL_WAIT_S = 0
assert abs(A._rooms_area() - 10) < 1e-6, A._rooms_area()
PTS = [[3, 6], [3, 5], [4, 5], [4, 6]]
zona = A.ctx.zones.add("clean", PTS, "Baño", 77)
A.ctx.zones.add("nogo", PTS, "", 77)
TWICE = "USER_SET_DEVICE_CLEANPREFERENCE_REQ"
areas = lambda: [f for o, f in sent if o == "DEVICE_MAPID_SET_AREA_CLEAN_INFO_REQ"]


def casa(area=10.0, battery=80, durante=None):
    """Una limpieza de toda la casa. Devuelve (salidas a por la zona antes de llegar a la base, en total)."""
    A.ctx.zone_clean = None; r.state.state, r.state.battery, r.state.area = "docked", 90, 0
    r.command(cmd.start()); A._after_all_step()
    for s in ("cleaning", "paused", "cleaning"):
        r.state.state, r.state.area = s, area; A._after_all_step()
        if durante and s == "cleaning": durante()
    assert not areas(), "mientras limpia no se manda nada"
    r.state.state, r.state.battery = "returning", battery
    A._after_all_step(); A._after_all_step(); antes = len(areas())
    r.state.state, r.state.area = "docked", 0
    A._after_all_step(); A._after_all_step()
    return antes, len(areas())


# la doble pasada elegida va con la orden, antes de arrancar; y también si está quitada
for v in (True, False):
    A.ctx.mqtt.prefs["twice"] = v; sent.clear(); r.command(cmd.start())
    ops = [o for o, _ in sent]
    assert dict(sent)[TWICE] == {2: v} and ops.index(TWICE) < ops.index("DEVICE_AUTO_CLEAN_REQ"), sent

sent.clear(); assert casa() == (1, 1), "al emprender la vuelta, una sola salida a por la zona"
a = areas()[0]; assert a[3] == 1 and [tuple(p.values()) for p in a[4][0][4]] == [tuple(map(float, p)) for p in PTS], a
assert A.ctx.zone_clean["kind"] == "clean_zone" and r.whole_clean is None
assert r.trail_new is False, "el recorrido de la casa se conserva al ir a por la zona"
for s in ("cleaning", "returning", "docked"):         # la limpieza de la zona no vuelve a lanzarla
    r.state.state = s; A._after_all_step()
assert len(areas()) == 1

sent.clear(); assert casa(area=3) == (0, 0), "casa a medias: no sale"
sent.clear(); assert casa(battery=20) == (0, 0), "poca batería: no sale"
sent.clear(); assert casa(durante=lambda: r.command(cmd.home())) == (0, 0), "a la base por orden del usuario: no sale"
sent.clear(); assert casa(durante=lambda: r.command(cmd.clean_rooms([10]))) == (0, 0), "otra limpieza: no sale"
A.ctx.zones.delete(zona["id"])
sent.clear(); assert casa() == (0, 0), "sin zonas de ese tipo no hace nada"

# vuelta a recargar a mitad de casa: no sale; sigue pendiente y remata cuando de verdad acaba
A.ctx.zones.add("clean", PTS, "Baño", 77); sent.clear()
r.state.state, r.state.battery, r.state.area = "docked", 90, 0; r.command(cmd.start())
for st, bat, m2 in (("cleaning", 20, 9), ("returning", 14, 9)):
    r.state.state, r.state.battery, r.state.area = st, bat, m2; A._after_all_step()
assert not areas() and r.whole_clean
r.state.state, r.state.battery = "cleaning", 80; A._after_all_step(); assert not areas()
r.state.state = "returning"; A._after_all_step(); assert len(areas()) == 1

# si no llega a arrancar, se olvida
r.state.state = "docked"; r.command(cmd.start()); r.whole_clean["ts"] = time.time() - A.ZONE_START_S - 1
A._after_all_step(); assert r.whole_clean is None
# corte: la zona no avanza, o el robot no se sitúa en el mapa -> a la base, una vez, y al historial
casas = lambda: [f for o, f in sent if o == "DEVICE_CHARGE_REQ"]
fallos = lambda: [h for h in A.ctx.history.list() if h.get("message") == A.ZONE_FAILED_MSG]
paso = lambda: asyncio.run(A._zone_guard_step())


def zona_en_marcha(kind="clean_zone"):
    sent.clear(); r.state.state, r.state.area, r.state.fault = "cleaning", 0.0, 0
    A.ctx.zone_clean = {"ts": time.time(), "started": True, "kind": kind, "points": PTS}
    paso()


def pasa(s): A.ctx.zone_clean["moved"] = A.ctx.zone_clean.get("moved", time.time()) - s


zona_en_marcha(); pasa(A.ZONE_STUCK_S - 60); paso(); assert not casas(), "aún puede estar de camino"
pasa(120); paso(); paso(); assert len(casas()) == 1 and len(fallos()) == 1
zona_en_marcha(); pasa(A.ZONE_STUCK_S - 60); r.state.area = 0.4; paso(); pasa(120); paso()
assert not casas(), "si suma superficie, sigue"
zona_en_marcha(); pasa(A.ZONE_STUCK_S + 60); r.state.state = "paused"; paso(); r.state.state = "cleaning"; paso()
assert not casas(), "el tiempo en pausa no cuenta"
zona_en_marcha(); r.state.state, r.state.fault = "error", 501; paso(); assert not casas(), "otro aviso: no se toca"
r.state.fault = 507; paso(); paso(); assert len(casas()) == 1 and len(fallos()) == 2
zona_en_marcha("clean_points"); pasa(A.ZONE_STUCK_S + 60); paso(); assert not casas()
A.ctx.zone_clean = None; paso()
assert A._add_fault_entry(501, "x", False)["code"] == 501

# perdido: una habitación o una zona sobre un mapa provisional -> a la base, una vez, y al historial
perdidos = lambda: [h for h in A.ctx.history.list() if h.get("message") == A.LOST_MSG]
guarda = lambda: asyncio.run(A._lost_guard_step())


def sale(orden, mapa=0, estado="cleaning", espera=A.LOST_S + 1):
    r.state.state, r.state.map_head_id, r.state.fault = "docked", 77, 0; r.command(orden); sent.clear()
    r.state.state, r.state.map_head_id = estado, mapa; guarda()
    if A.ctx.lost_since: A.ctx.lost_since -= espera
    guarda(); guarda(); return len(casas())


assert sale(cmd.clean_rooms([10])) == 1 and len(perdidos()) == 1
assert sale(cmd.set_area([{"points": PTS, "name": "", "id": 1}], 77, top_area_type=3)) == 1 and len(perdidos()) == 2
assert sale(cmd.clean_rooms([10]), espera=0) == 0, "un instante sin mapa no basta"
assert sale(cmd.clean_rooms([10]), mapa=77) == 0 and sale(cmd.start()) == 0, "situado, o la casa entera: sigue"
assert sale(cmd.clean_rooms([10]), estado="paused") == 0
r.state.map_head_id = 0; r.command(cmd.clean_rooms([10])); assert r.map_clean is None, "ya estaba en un mapa provisional"
assert len(perdidos()) == 2; r.state.map_head_id = 77

# en las demás generaciones, nada
A.LEGACY = False; r.whole_clean = {"ts": 0, "started": True, "area": 99}; A._after_all_step(); assert r.whole_clean
print("todo OK")
