"""Menos tráfico mientras limpia: a la interfaz solo van los puntos nuevos del recorrido, a Home Assistant
solo lo que cambia, y la página se sirve comprimida y siempre actual."""
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import asyncio, json, tempfile
D = tempfile.mkdtemp()
os.chdir(D)
os.environ.update(DATA_DIR=D, CONGA_MODE="mock", CONGA_BACKEND="new", MQTT_HOST="")
from backend import app as A
r = A.ctx.robot


class WS:
    def __init__(self): self.got = []
    async def send_text(self, m): self.got.append(json.loads(m))


# --- recorrido
def pose():
    ws = WS(); A.clients.add(ws)
    asyncio.run(A.broadcast_pose()); A.clients.discard(ws)
    return [m for m in ws.got if m["type"] == "pose"][0]


r.pose = {"x": 1, "y": 1, "angle": 0}
r.trail = [[0, 0], [1, 0]]
assert pose()["trail"] == [[0, 0], [1, 0]], "la primera vez, entero"
r.trail.append([2, 0])
m = pose()
assert (m["from"], m["add"], "trail" in m) == (2, [[2, 0]], False), m
assert pose()["add"] == [], "sin puntos nuevos"
r.trail = r.trail[::2]                                     # submuestreo o limpieza nueva: es otra lista
assert pose()["trail"] == [[0, 0], [2, 0]]
r.trail = []
assert pose()["trail"] == []

# --- legacy: una limpieza de toda la casa conserva el recorrido entero (una real: 53 m², unos 3600 puntos)
from conga_core.legacy.robot import MAX_TRAIL
assert MAX_TRAIL >= 6000

# --- MQTT
from backend.mqtt_bridge import MqttBridge
class Client:
    def __init__(self): self.pubs = []
    def publish(self, topic, payload, retain=True): self.pubs.append((topic, payload))


br = A.ctx.mqtt
br.client = c = Client()
br.publish_state(only_new=True); todo = len(c.pubs); assert todo > 3, c.pubs
c.pubs.clear(); br.publish_state(only_new=True); assert c.pubs == [], "nada ha cambiado"
r.state.battery = 41
br.publish_state(only_new=True); assert len(c.pubs) == 1 and json.loads(c.pubs[0][1])["battery_level"] == 41, c.pubs
br._pub(c.pubs[0][0], "otra cosa"); c.pubs.clear()         # publicado por otro lado: se corrige
br.publish_state(only_new=True); assert len(c.pubs) == 1
c.pubs.clear(); br.publish_state(); assert len(c.pubs) == todo - 1, (todo, c.pubs)   # completa (la disponibilidad va aparte)
br.client = None


# --- HTTP
async def get(path, **h):
    out = []
    async def send(m): out.append(m)
    pend = [{"type": "http.request", "body": b"", "more_body": False}]
    async def receive():
        if pend: return pend.pop()
        await asyncio.sleep(3600)          # el cliente sigue ahí
    await A.app({"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET", "path": path, "raw_path": path.encode(), "root_path": "",
                 "scheme": "http", "query_string": b"", "headers": [(k.replace("_", "-").encode(), v.encode()) for k, v in h.items()],
                 "client": ("127.0.0.1", 1), "server": ("x", 80)}, receive, send)
    return out[0]["status"], {k.decode(): v.decode() for k, v in out[0]["headers"]}, sum(len(m.get("body", b"")) for m in out[1:])


st, h, n = asyncio.run(get("/", accept_encoding="gzip"))
size = os.path.getsize(os.path.join(ROOT, "backend", "static", "index.html"))
assert st == 200 and h["content-encoding"] == "gzip" and n < size / 2 and h["cache-control"] == "no-cache", (st, h, n)
st, h2, n = asyncio.run(get("/", if_none_match=h["etag"]))
assert (st, n) == (304, 0), "sin cambios no se vuelve a descargar"
print("todo OK")
