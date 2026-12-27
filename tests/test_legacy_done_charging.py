"""Gen. legacy: al acabar una limpieza completa, el 4090 se queda en workMode 11 cargando en la base.
Eso es «en la base», no «limpiando» (visto en un 05423, #63; y en el 05421 de Alberto el 2026-12-27)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from conga_core.legacy import robot as LR

assert LR.legacy_state(0, 11, True, 2101) == "docked", "11 + cargando = en la base"
assert LR.legacy_state(0, 11, False, 0) == "cleaning", "11 sin cargar sigue limpiando"
assert LR.legacy_state(1, 11, True, 0) == "error", "un error manda sobre el 11"
# el caso real de hoy: estado completo con workMode 11 y carga activa -> docked
r = LR.LegacyRobot.__new__(LR.LegacyRobot)
r.state = LR.RobotState(); r._notify = lambda: None
r._update_cleaning_room = lambda: None
r._apply_status({3: [11], 4: [106], 5: [1], 6: [0], 7: [2101], 10: [117], 11: [9531]})
assert r.state.state == "docked" and r.state.charging, (r.state.state, r.state.charging)
print("ok")
