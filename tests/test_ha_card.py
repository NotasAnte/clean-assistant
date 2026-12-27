"""La tarjeta de Home Assistant: la casa, el recorrido entero y la posición en metros van por MQTT."""
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import asyncio, base64, json, math, random, tempfile, zlib
D = tempfile.mkdtemp(); os.chdir(D)
os.environ.update(DATA_DIR=D, CONGA_MODE="mock", CONGA_BACKEND="new", MQTT_HOST="")
from backend import app as A
from backend.mqtt_bridge import strokes, STROKE_TOL


class Client:
    def __init__(self): self.pubs = []
    def publish(self, topic, payload, retain=True): self.pubs.append((topic, payload, retain))
    def de(self, fin): return [json.loads(p) for t, p, _ in self.pubs if t.endswith(fin) and p]


# --- trazos: las rectas se quedan en sus extremos y nada se aparta de lo que hizo el robot
assert strokes([]) == [] and strokes([[1, 1]]) == []
assert strokes([[i / 10, 0] for i in range(21)]) == [[0, 0, 200, 0]]
assert strokes([[0, 0], [.5, 0], [.5, .5]]) == [[0, 0, 50, 0, 50, 50]], "las esquinas se conservan"
assert strokes([[0, 0], [.5, 0], [0.1, 0]]) == [[0, 0, 50, 0, 10, 0]], "ir y volver por la misma recta también"
assert strokes([[0, 0], [.5, 0], [3, 0], [3.5, 0]]) == [[0, 0, 50, 0], [300, 0, 350, 0]], "un silencio largo no se une"
random.seed(1); x = y = a = 0.0; tr = []
for i in range(7000):
    a += random.gauss(0, .15); x += .1 * math.cos(a); y += .1 * math.sin(a); tr.append([round(x, 3), round(y, 3)])
s = strokes(tr); assert len(s) == 1
P = [(s[0][i] / 100, s[0][i + 1] / 100) for i in range(0, len(s[0]), 2)]
assert math.dist(P[0], tr[0]) < .01 and math.dist(P[-1], tr[-1]) < .01 and len(P) < len(tr) * .8, len(P)


def lejos(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]; n = dx * dx + dy * dy
    k = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n)) if n else 0
    return math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy)


peor = max(min(lejos(p, P[j], P[j + 1]) for j in range(len(P) - 1)) for p in tr[::50])
assert peor < STROKE_TOL + .015, peor

# --- lo que se publica
r, br = A.ctx.robot, A.ctx.mqtt
cel = bytes([0, 10, 10, 255, 1, 60])
r.map = {"bbox": [100, 200, 3, 2], "world": {"min_x": -20.0, "min_y": -20.0, "res": 0.05}, "charger": {"x": 1, "y": 1, "angle": 0},
         "cells_b64": base64.b64encode(cel).decode(), "rooms": [{"id": 10, "name": "Cocina"}, {"id": 11, "name": "Habitación 11", "named": False}]}
r.state.map_head_id, r.state.state = 7, "docked"; A._active_map = lambda: r.state.map_head_id
CASA = {"muebles": [{"tipo": "mesa", "x": 1, "y": 1, "giro": 0, "w": 1, "d": 1}]}
A.ctx.houses.set(7, CASA); br.client = c = Client()
br.publish_house(); h = c.de("/house3d")[0]
assert zlib.decompress(base64.b64decode(h["cells_z"])) == cel and h["mapid"] == 7 and h["house"]["muebles"][0]["tipo"] == "mesa"
assert [q["name"] for q in h["rooms"]] == ["Cocina", ""] and all(t[2] for t in c.pubs)
c.pubs.clear(); br.publish_house(); assert not c.pubs, "sin cambios no se repite"
asyncio.run(A.save_house({"mapid": 7, "house": {**CASA, "suelo": "granito"}})); assert c.de("/house3d")[0]["house"]["suelo"] == "granito"
c.pubs.clear(); r.state.state = "cleaning"; r.map = {**r.map, "cells_b64": base64.b64encode(cel[::-1]).decode()}
br.publish_house(); assert not c.pubs, "limpiando, el mapa cambia sin parar: se espera"
r.state.state = "docked"; r.state.map_head_id = 0; br.publish_house(); assert not c.pubs, "mapa provisional: se queda la casa"
r.state.map_head_id = 7; br.publish_house(); assert len(c.de("/house3d")) == 1
r.pose = {"x": 1, "y": 2, "angle": 0}; c.pubs.clear(); br.publish_pose(); p = c.de("/pose")[0]
assert (p["x_m"], p["y_m"]) == (-14.95, -9.9), p
r.pose = {"x": 0, "y": 0, "angle": 0}; c.pubs.clear(); asyncio.run(A.broadcast_map())
assert c.de("/pose")[0]["x_m"] == -15.0, "al llegar a la base la posición viene con el mapa: también se publica"
c.pubs.clear(); r.trail = [[0, 0], [.5, 0], [1, 0]]; br.publish_path(); assert c.de("/path")[0] == {"points": 3, "strokes": [[0, 0, 100, 0]]}
c.pubs.clear(); br.publish_path(); assert not c.pubs
r.trail = []; br.publish_path(); assert c.de("/path")[0]["strokes"] == []
c.pubs.clear(); br.publish_discovery(); conf = [t for t, *_ in c.pubs if t.endswith("_house3d/config") or t.endswith("_path/config")]
assert len(conf) == 2, conf
# al arrancar: el mapa sale de la caché y el robot aún no ha dicho cuál es. No se pisa la casa retenida en
# el broker con una sin muebles, y se publica en cuanto lo dice, aunque el mapa sea el mismo
br._house_sent = None; br._last_pub.clear(); r.state.map_head_id, r.state.online, r.state.state = None, False, "unknown"
c.pubs.clear(); br.publish_house(); br.publish_house(force=True); br.publish_discovery(); br.publish_state(); assert not c.de("/house3d"), "sin saber el mapa"
r.state.online, r.state.map_head_id, r.state.state = True, 7, "docked"; br.publish_state(only_new=True)
assert [h["house"]["muebles"][0]["tipo"] for h in c.de("/house3d")] == ["mesa"]
c.pubs.clear(); br.publish_state(only_new=True); assert not c.de("/house3d"), "una sola vez"
br.client = None

js = A.ha_card(); txt = js.body.decode()
assert all(k in txt for k in ("root.Plano", "define('casa-3d'", "define('clean-assistant-house'")) and js.media_type.startswith("text/javascript")
print("todo OK")
