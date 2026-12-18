"""Exports simulator meshes from the Blender files: the drone body (Mark's scan, reduced) and the portal rift.
Run after make_models.py:  python3 tools/make_sim_meshes.py
"""
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'sim' / 'meshes'
OUT.mkdir(parents=True, exist_ok=True)


def export(blend, names, out, scale=1.0):
    bpy.ops.wm.open_mainfile(filepath=str(ROOT / 'assets' / 'models' / blend))
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.data.objects:
        if o.type == 'MESH' and (names is None or o.name in names):
            o.select_set(True)
    bpy.ops.wm.stl_export(filepath=str(OUT / out), export_selected_objects=True, global_scale=scale, apply_modifiers=True)
    print('wrote', out)


export('drone.blend', {'body'}, 'drone_body.stl')
export('rift.blend', None, 'rift.stl', scale=0.14)  # 14 cm across, a bit bigger than the 9.5 cm marker
