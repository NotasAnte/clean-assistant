"""Si el robot pasa un rato sin dar su posición, la imagen del mapa no une los dos puntos con una recta
inventada; el recorrido seguido sí se dibuja."""
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import base64
from conga_core.mapimage import render_png

W = H = 80
m = {"name": "x", "bbox": [0, 0, W, H], "world": {"min_x": 0.0, "min_y": 0.0, "res": 0.05},
     "cells_b64": base64.b64encode(bytes([10]) * (W * H)).decode(), "rooms": [], "stored_zones": [],
     "robot": None, "charger": None}
png = lambda trail: render_png(m, live=True, trail=trail)[0]
empty = png([])
assert png([[0.5, 0.5], [3.5, 3.5]]) == empty, "un hueco de más de 1 m no se une"
assert png([[0.5, 0.5], [0.9, 0.5]]) != empty, "un tramo seguido sí se dibuja"
assert png([[0.5, 0.5], [0.9, 0.5], [3.5, 3.5]]) == png([[0.5, 0.5], [0.9, 0.5]]), "y el hueco no borra lo anterior"
print("todo OK")
