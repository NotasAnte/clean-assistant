"""Gen. legacy: leer la succión/agua que INFORMA el robot (campos 8 y 12 del status) y exponerla,
para comparar con la pedida (p. ej. ver si la succión enviada antes de arrancar se aplica, #63)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from conga_core.config import RobotConfig
from conga_core.legacy import robot as LR

r = LR.LegacyRobot(RobotConfig())
logs = []; r.log = lambda *a, **k: logs.append(" ".join(str(x) for x in a))
r._update_cleaning_room = lambda: None; r._notify = lambda: None

# status con succión (campo 8) y agua (campo 12)
r._apply_status({3: [1], 8: [2], 12: [11]})
assert (r.state.reported_fan, r.state.reported_water) == (2, 11), (r.state.reported_fan, r.state.reported_water)
assert any("cleanPreference(8)=2" in l and "waterLevel(12)=11" in l for l in logs), logs
# sin cambio, no vuelve a registrar
logs.clear(); r._apply_status({3: [1], 8: [2], 12: [11]})
assert not logs, logs
# un firmware sin esos campos: quedan en None y se registra una vez
r2 = LR.LegacyRobot(RobotConfig()); l2 = []; r2.log = lambda *a, **k: l2.append(" ".join(map(str, a)))
r2._update_cleaning_room = lambda: None; r2._notify = lambda: None
r2._apply_status({3: [0], 5: [1]})
assert r2.state.reported_fan is None and r2.state.reported_water is None, "sin el campo, se queda en None"
# sale en /api/state (to_dict)
assert "reported_fan" in r.state.to_dict() and "reported_water" in r.state.to_dict()
print("ok")
