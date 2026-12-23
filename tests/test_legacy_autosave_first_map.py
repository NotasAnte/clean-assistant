"""Gen. legacy (#12): el mapa pendiente se guarda solo al volver a la base si el robot no tenía ninguno.
Con uno ya guardado nunca: puede ser el mapa parcial de un robot que se ha perdido."""
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import asyncio, tempfile
D = tempfile.mkdtemp()
os.chdir(D)
os.environ.update(DATA_DIR=D, CONGA_MODE="mock", CONGA_BACKEND="new", MQTT_HOST="", ROBOT_DID="123456")
from backend import app as A

c = A.ctx
s, ID = c.robot.state, 1700000000
saves, answer = [], {"result": 0}
ok = 0
def check(cond, msg):
    global ok
    assert cond, msg
    ok += 1

def command(x):                              # como LegacyRobot: baja el aviso, notifica y envía
    if x["control"] == "setSaveMap":
        saves.append(x["isSave"])
        s.pending_map = False
        c.robot.on_update()
    return dict(answer)

def go(state, pending=None):
    s.state = state
    if pending is not None:
        s.pending_map = pending
    c.robot.on_update()

def fresh(mid=0, maps=(), deleted=(), saved=None, robot_maps=()):
    saves.clear()
    c.first_map = None
    s.map_head_id, s.pending_map, s.state = mid, None, "docked"
    c.house_maps.maps = [{"id": i, "name": "", "house": "", "alias": ""} for i in maps]
    c.house_maps.deleted, c.house_maps.saved = set(deleted), saved
    c.robot.map = {"name": "", "rooms": [], "house": {"maps": [{"id": i, "name": ""} for i in robot_maps]}}

def clean():
    go("cleaning"); go("returning", True); go("docked")

async def main():
    global answer
    async with A.lifespan(A.app):
        c.robot.command = command
        A.LEGACY = True
        # robot sin mapa
        fresh(maps=[0])
        go("cleaning"); go("paused"); go("cleaning"); go("returning", True); go("idle")
        check(saves == [], "todavía no está en la base")
        go("docked")
        check(saves == [1], "primer mapa, guardado al llegar a la base")
        go("docked", True)
        check(saves == [1] and s.pending_map, "una sola vez; si el robot insiste, queda el aviso")
        fresh()
        go("cleaning"); go("docked"); go("docked", True)
        check(saves == [1], "el aviso puede llegar ya en la base")
        # nunca si hay o ha habido un mapa
        for name, kw in (("activo", {"mid": ID}), ("en la lista del robot", {"robot_maps": [ID]}),
                         ("registrado", {"saved": ID, "maps": [ID]}), ("maps.json antiguo", {"maps": [0, ID]}),
                         ("varios", {"maps": [ID, ID + 1]}), ("borrado solo en CA", {"deleted": [ID]}),
                         ("reiniciado, pero el robot aún lo tiene", {"saved": 0, "robot_maps": [ID]})):
            fresh(**kw)
            clean()
            check(saves == [] and s.pending_map, f"no se guarda: mapa {name}")
        # reiniciado desde CA: el siguiente es el primero
        fresh(maps=[ID], saved=ID)
        await A.post_command({"action": "reset_map"})
        clean()
        check(saves == [1], "tras reiniciar el mapa")
        # sin una limpieza por medio (p. ej. CA arranca con el aviso puesto) decide el usuario
        fresh()
        go("docked", True)
        check(saves == [], "sin limpieza previa")
        # descartado por el usuario: no se le lleva la contraria, ni aunque el robot repita el aviso
        fresh()
        go("cleaning", True)
        await A.post_command({"action": "pending_map", "save": False})
        go("cleaning", True); go("returning"); go("docked"); go("docked", True)
        check(saves == [0], "descartado durante la limpieza")
        clean()
        check(saves == [0, 1], "la limpieza siguiente vuelve a contar")
        # la orden no llega al robot: se reintenta
        fresh()
        answer = {"ok": False, "error": "robot no conectado"}
        clean()
        check(s.pending_map and saves, "sigue pendiente")
        answer = {"result": 0}
        go("docked")
        check(not s.pending_map and saves[-1] == 1, "reintento")
        # gen. nueva: sin cambios
        A.LEGACY = False
        fresh()
        clean()
        check(saves == [], "solo la gen. legacy")
asyncio.run(main())
print(f"ok ({ok} comprobaciones)")
