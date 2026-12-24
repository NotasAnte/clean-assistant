"""La casa en 3D: paredes corregidas, puertas y muebles de cada mapa (house.json).

Todo va en coordenadas del robot (metros, las mismas que las zonas): si el mapa crece o se gira la
vista, la casa sigue en su sitio, y el mismo contenido sirve para exportar e importar.
"""
from __future__ import annotations
import math
import re

from conga_core import jsonstore

MAX_ITEMS, MAX_POINTS, MAX_ABS = 400, 400, 1000.0
_KIND = re.compile(r"[a-z0-9_]{1,24}")
_COLOR = re.compile(r"#[0-9a-fA-F]{6}")
DOORS = ("puerta", "cerrada", "cristal", "ventana")
FINISHES = ("", "granito")


def _num(v, lo=-MAX_ABS, hi=MAX_ABS) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not lo <= v <= hi:
        raise ValueError("número fuera de rango")
    return round(float(v), 5)


def _point(p) -> list[float]:
    if not isinstance(p, (list, tuple)) or len(p) != 2:
        raise ValueError("punto no válido")
    return [_num(p[0]), _num(p[1])]


def _list(v, limit) -> list:
    if not isinstance(v, list) or len(v) > limit:
        raise ValueError("lista no válida")
    return v


def _room_id(v) -> int:
    return int(_num(v, 0, 255))


def _walls(w) -> dict | None:
    if w is None:
        return None
    if not isinstance(w, dict):
        raise ValueError("paredes no válidas")
    polis = [{"id": _room_id(q["id"]), "n": int(_num(q.get("n", 0), 0, 1e9)),
              "p": [_point(p) for p in _list(q["p"], MAX_POINTS)]} for q in _list(w["polis"], 100)]
    if not polis or any(len(q["p"]) < 3 for q in polis):
        raise ValueError("habitación sin contorno")
    out = {"angulo": _num(w["angulo"], -7, 7), "polis": polis}
    if w.get("puertas") is not None:
        out["puertas"] = []
        for d in _list(w["puertas"], 200):
            if d["t"] not in DOORS:
                raise ValueError("puerta no válida")
            out["puertas"].append({"t": d["t"], "a": _point(d["a"]), "b": _point(d["b"]),
                                   "h": _point(d["h"]) if d.get("h") else None})
    return out


def _item(q) -> dict:
    if not _KIND.fullmatch(str(q["tipo"])):
        raise ValueError("mueble no válido")
    out = {"tipo": str(q["tipo"]), "x": _num(q["x"]), "y": _num(q["y"]), "giro": _num(q.get("giro", 0)),
           "w": _num(q["w"], .02, 20), "d": _num(q["d"], .02, 20)}
    if q.get("color") is not None:
        if not _COLOR.fullmatch(str(q["color"])):
            raise ValueError("color no válido")
        out["color"] = q["color"]
    if q.get("hojas") is not None:
        out["hojas"] = int(_num(q["hojas"], 1, 20))
    for k in ("pasa", "pared", "movil"):  # el robot cabe debajo / anclada a la pared / se aparta para limpiar
        if q.get(k):
            out[k] = True
    return out


def clean(house) -> dict:
    """Devuelve la casa solo con lo conocido y dentro de límites. ValueError si no es válida:
    puede venir de un archivo de otra persona."""
    try:
        rooms = {str(_room_id(int(k))): str(v)[:60] for k, v in (house.get("habitaciones") or {}).items()}
        finish = house.get("suelo") or ""
        if finish not in FINISHES or len(rooms) > 255:
            raise ValueError("casa no válida")
        return {"paredes": _walls(house.get("paredes")), "suelo": finish,
                "sillas_arriba": bool(house.get("sillas_arriba")), "habitaciones": rooms,
                "muebles": [_item(q) for q in _list(house.get("muebles", []), MAX_ITEMS)]}
    except (KeyError, TypeError, AttributeError, OverflowError) as e:
        raise ValueError("casa no válida") from e


class HouseStore:
    def __init__(self, path: str = "house.json"):
        self.path = path
        data = jsonstore.load(path, {}).get("houses")
        self.houses: dict[str, dict] = {}
        self.replace(data if isinstance(data, dict) else {}, save=False)

    def _save(self):
        jsonstore.save(self.path, {"houses": self.houses}, indent=1)

    def get(self, mapid) -> dict | None:
        return self.houses.get(str(mapid or 0))

    def set(self, mapid, house) -> dict | None:
        """Guarda la casa de un mapa (None la quita)."""
        house = None if house is None else clean(house)
        if house is None:
            self.houses.pop(str(mapid or 0), None)
        else:
            self.houses[str(mapid or 0)] = house
        self._save()
        return house

    def replace(self, houses: dict, save: bool = True):
        """Todas las casas de golpe (importar o restaurar): las que no valen se descartan."""
        out = {}
        for k, v in houses.items():
            try:
                out[str(int(k))] = clean(v)
            except (ValueError, TypeError):
                continue
        self.houses = out
        if save:
            self._save()
