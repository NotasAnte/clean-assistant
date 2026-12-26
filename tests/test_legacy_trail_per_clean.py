"""Gen. legacy: el recorrido empieza de cero en cada limpieza, y se conserva al reanudar, al salir de un
error, al seguir tras recargar y al rematar la casa con las zonas guardadas."""
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from conga_core import commands as cmd
from conga_core.config import RobotConfig
from conga_core.legacy import robot as LR

r = LR.LegacyRobot(RobotConfig()); r.log = lambda *a, **k: None
r._send = lambda op, f: {"result": 0}
r._in_background = lambda fn, *a: {"result": 0}
r.map = {"world": {"res": .05, "min_x": -20, "min_y": -20}, "bbox": [0, 0, 800, 800], "rooms": []}
X = [0.0]


def st(state, bat=80):
    """Estado real del robot: 1 workMode limpiando, 10 volviendo, 4 en pausa, 0 en la base."""
    mode = {"cleaning": 1, "returning": 10, "paused": 4, "docked": 0, "idle": 0, "error": 4}[state]
    r._apply_status({1: [77], 3: [mode], 4: [bat * 2], 5: [int(state == "docked")], 6: [int(state == "error")],
                     7: [501 if state == "error" else 0]})
    assert r.state.state == state, (r.state.state, state)
    X[0] += 1; r._on_pose({"x": X[0] % 15, "y": 0.0, "phi": 0.0})


def limpia(bat=80, *fin):
    """Deja una limpieza hecha, con recorrido, y pasa por los estados `fin`."""
    st("docked"); r.command(cmd.start()); st("cleaning", bat); st("cleaning", bat)
    assert len(r.trail) == 2, r.trail
    for s in fin: st(s, bat)


FIN = ("returning", "docked")
for orden in (cmd.start(), {"control": "setRoomClean", "roomsID": [10]},
              cmd.set_area([{"points": [[0, 0], [1, 0], [1, 1], [0, 1]], "name": "", "id": 1}], 77, top_area_type=3)):
    limpia(80, *FIN); assert len(r.trail) == 2, "en la base se sigue viendo lo que hizo"
    r.command(orden); assert len(r.trail) == 2, "hasta que no sale, tampoco se borra"
    st("cleaning"); assert len(r.trail) == 1, (orden, r.trail)
    limpia(10, *FIN); r.command(orden); st("cleaning"); assert len(r.trail) == 1, "mandada aquí: nueva aunque volviera sin batería"

# sin orden de Clean Assistant (horario, botón del robot)
limpia(80, *FIN); st("cleaning"); assert len(r.trail) == 1, r.trail
# volvió solo sin batería: continúa la misma; si han pasado horas, es otra
limpia(15, *FIN); st("cleaning"); assert len(r.trail) == 3, r.trail
limpia(15, *FIN); r._recharge_ts -= LR.RECHARGE_MAX_S + 1; st("cleaning"); assert len(r.trail) == 1, r.trail
# sin batería, pero porque se le mandó a la base
limpia(15); r.command(cmd.home()); st("returning", 15); st("docked", 15); st("cleaning"); assert len(r.trail) == 1, r.trail

# la misma limpieza: pausa, error, vuelta cancelada y «empezar» estando en pausa
limpia(80, "paused"); r.command(cmd.resume()); st("cleaning"); assert len(r.trail) == 3, r.trail
limpia(80, "paused"); r.command(cmd.start()); st("cleaning"); assert len(r.trail) == 3, r.trail
limpia(80, "error", "paused", "cleaning"); assert len(r.trail) == 3, r.trail
limpia(80); r.command(cmd.home()); st("returning"); r.command(cmd.cancel_home()); st("cleaning"); assert len(r.trail) == 3, r.trail

# otra habitación mandada a la vuelta: nueva. La zona con la que se remata la casa: la misma
limpia(80, "returning"); r.command({"control": "setRoomClean", "roomsID": [10]}); st("idle"); st("cleaning"); assert len(r.trail) == 1, r.trail
limpia(80, "returning"); r.command({"control": "setRoomClean", "roomsID": [10]}); r.trail_new = False
st("idle"); st("cleaning"); assert len(r.trail) == 3, r.trail
print("ok")
