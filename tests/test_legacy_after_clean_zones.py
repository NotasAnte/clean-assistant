"""«Toda la casa» en la gen. legacy: manda la doble pasada elegida y, al volver a la base, limpia las zonas
guardadas de tipo «clean» (sitios que el robot ve pero no registra como habitación)."""
import base64, os, sys, tempfile, time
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
    """Una limpieza de toda la casa, de la base a la base."""
    A.ctx.zone_clean = None; r.state.state, r.state.battery, r.state.area = "docked", 90, 0
    r.command(cmd.start()); A._after_all_step()
    for s in ("cleaning", "paused", "cleaning", "returning"):
        r.state.state, r.state.area = s, area; A._after_all_step()
        if durante and s == "cleaning": durante()
    assert not areas(), "mientras limpia no se manda nada"
    r.state.state, r.state.area, r.state.battery = "docked", 0, battery
    A._after_all_step(); A._after_all_step()
    n = len(areas()); return n


# la doble pasada elegida va con la orden, antes de arrancar; y también si está quitada
for v in (True, False):
    A.ctx.mqtt.prefs["twice"] = v; sent.clear(); r.command(cmd.start())
    ops = [o for o, _ in sent]
    assert dict(sent)[TWICE] == {2: v} and ops.index(TWICE) < ops.index("DEVICE_AUTO_CLEAN_REQ"), sent

sent.clear(); assert casa() == 1, "al terminar, una sola salida a por la zona"
a = areas()[0]; assert a[3] == 1 and [tuple(p.values()) for p in a[4][0][4]] == [tuple(map(float, p)) for p in PTS], a
assert A.ctx.zone_clean["kind"] == "clean_zone" and r.whole_clean is None
for s in ("cleaning", "returning", "docked"):         # la limpieza de la zona no vuelve a lanzarla
    r.state.state = s; A._after_all_step()
assert len(areas()) == 1

sent.clear(); assert casa(area=3) == 0, "casa a medias: no sale"
sent.clear(); assert casa(battery=20) == 0, "poca batería: no sale"
sent.clear(); assert casa(durante=lambda: r.command(cmd.home())) == 0, "a la base por orden del usuario: no sale"
sent.clear(); assert casa(durante=lambda: r.command(cmd.clean_rooms([10]))) == 0, "otra limpieza: no sale"
A.ctx.zones.delete(zona["id"])
sent.clear(); assert casa() == 0, "sin zonas de ese tipo no hace nada"

# si no llega a arrancar, se olvida
r.state.state = "docked"; r.command(cmd.start()); r.whole_clean["ts"] = time.time() - A.ZONE_START_S - 1
A._after_all_step(); assert r.whole_clean is None
# en las demás generaciones, nada
A.LEGACY = False; r.whole_clean = {"ts": 0, "started": True, "area": 99}; A._after_all_step(); assert r.whole_clean
print("todo OK")
