"""Builds the Predator Scope 3D models with Blender (bpy) and exports them for the game.

Bots are built 1 unit tall (the game scales them to real size: Mite 6 cm ... Colossus 16 m),
front facing Blender -Y (= +Z in glTF / three.js), origin at the base center, Z up.
Parts the game animates are named: leg0.., arm0/arm1 (pivot at hip/shoulder), rotor_*, eye_*, core, shards.
Materials: Armor, Plate, Neon, Eye, Wing, Core (the game recolors Neon/Eye to the theme).
The drone sentry is Mark's own 3D scan of his drone, reduced to about 8,000 triangles, in meters.

Run: python3 tools/make_models.py  [path/to/drone_scan.stl]
Outputs: www/models/<name>.glb, assets/models/<name>.blend, assets/models/previews/*.png
"""
import math
import sys
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parent.parent
GLB = ROOT / 'www' / 'models'
BLEND = ROOT / 'assets' / 'models'
PREV = BLEND / 'previews'
SCAN = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets' / 'scan' / 'drone_scan.stl'
R = math.radians


# ---------- helpers ----------
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, base, metal=0.0, rough=0.5, emit=None, strength=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*base, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = strength
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        try:
            m.surface_render_method = 'BLENDED'
        except AttributeError:
            m.blend_method = 'BLEND'
    return m


def mats():
    return {
        'armor': material('Armor', (0.06, 0.06, 0.08), 0.75, 0.32),
        'plate': material('Plate', (0.2, 0.2, 0.25), 0.55, 0.38),
        'neon': material('Neon', (1, 1, 1), 0, 0.3, (1, 1, 1), 4),
        'eye': material('Eye', (1, 1, 1), 0, 0.2, (1, 1, 1), 8),
        'wing': material('Wing', (0.8, 0.9, 1), 0, 0.1, (0.5, 0.7, 1), 1.5, 0.35),
        'core': material('Core', (0.1, 0.02, 0.2), 0, 0.2, (0.6, 0.2, 1), 3, 0.85),
    }


def smooth(o, angle=0.7):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=angle)
    except Exception:
        bpy.ops.object.shade_smooth()


def add(kind, name, m, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), bevel=0.0, **kw):
    if kind == 'box':
        bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    elif kind == 'cyl':
        bpy.ops.mesh.primitive_cylinder_add(vertices=kw.get('v', 16), radius=1, depth=1, location=loc, rotation=rot)
    elif kind == 'cone':
        bpy.ops.mesh.primitive_cone_add(vertices=kw.get('v', 16), radius1=kw.get('r1', 1), radius2=kw.get('r2', 0),
                                        depth=1, location=loc, rotation=rot)
    elif kind == 'sph':
        bpy.ops.mesh.primitive_uv_sphere_add(segments=kw.get('seg', 16), ring_count=kw.get('rings', 8), radius=1,
                                             location=loc, rotation=rot)
    elif kind == 'torus':
        bpy.ops.mesh.primitive_torus_add(major_radius=kw['R'], minor_radius=kw['r'], major_segments=kw.get('seg', 24),
                                         minor_segments=kw.get('mseg', 6), location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    o.data.materials.clear()
    o.data.materials.append(m)
    if bevel:
        mod = o.modifiers.new('bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = 'ANGLE'
        bpy.ops.object.modifier_apply(modifier=mod.name)
    smooth(o)
    return o


def join(name, parts, pivot):
    """Merge parts into one object with its origin at pivot (hip, shoulder, rotor hub...)."""
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    bpy.context.scene.cursor.location = pivot
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    return o


def root(name, objs):
    bpy.ops.object.empty_add(location=(0, 0, 0))
    r = bpy.context.active_object
    r.name = name
    for o in objs:
        mw = o.matrix_world.copy()
        o.parent = r
        o.matrix_world = mw
    return r


def tris(objs):
    n = 0
    for o in objs:
        if o.type == 'MESH':
            o.data.calc_loop_triangles()
            n += len(o.data.loop_triangles)
    return n


def export(r, name):
    bpy.ops.object.select_all(action='DESELECT')
    r.select_set(True)
    for c in r.children_recursive:
        c.select_set(True)
    GLB.mkdir(parents=True, exist_ok=True)
    BLEND.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(GLB / f'{name}.glb'), export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / f'{name}.blend'))
    t = tris(r.children_recursive)
    size = (GLB / f'{name}.glb').stat().st_size
    print(f'{name}: {t} triangles, {size / 1024:.0f} KB')
    return t


# ---------- bots (1 unit tall) ----------
def trooper(M):
    parts = []
    for i, x in enumerate((-0.1, 0.1)):
        leg = [add('box', 'boot', M['armor'], (x, -0.02, 0.03), scale=(0.11, 0.16, 0.06), bevel=0.015),
               add('cone', 'shin', M['armor'], (x, 0, 0.16), scale=(1, 1, 0.2), r1=0.045, r2=0.055),
               add('sph', 'knee', M['plate'], (x, -0.035, 0.27), scale=(0.05, 0.05, 0.04)),
               add('cone', 'thigh', M['armor'], (x, 0, 0.37), scale=(1, 1, 0.2), r1=0.05, r2=0.065)]
        parts.append(join(f'leg{i}', leg, (x, 0, 0.48)))
    body = [add('box', 'pelvis', M['armor'], (0, 0, 0.5), scale=(0.3, 0.16, 0.1), bevel=0.02),
            add('cyl', 'waist', M['plate'], (0, 0, 0.57), scale=(0.1, 0.1, 0.08)),
            add('box', 'torso', M['armor'], (0, 0, 0.72), scale=(0.38, 0.22, 0.26), bevel=0.04),
            add('box', 'chest', M['plate'], (0, -0.11, 0.75), scale=(0.3, 0.06, 0.16), bevel=0.02),
            add('box', 'stripe', M['neon'], (0, -0.142, 0.79), scale=(0.2, 0.01, 0.02)),
            add('box', 'belt', M['neon'], (0, -0.082, 0.52), scale=(0.3, 0.01, 0.015)),
            add('box', 'pack', M['plate'], (0, 0.15, 0.73), scale=(0.26, 0.1, 0.22), bevel=0.02),
            add('box', 'vent', M['neon'], (-0.07, 0.202, 0.73), scale=(0.04, 0.01, 0.12)),
            add('box', 'vent', M['neon'], (0.07, 0.202, 0.73), scale=(0.04, 0.01, 0.12)),
            add('cyl', 'neck', M['plate'], (0, 0, 0.875), scale=(0.04, 0.04, 0.05)),
            add('sph', 'head', M['armor'], (0, -0.01, 0.94), scale=(0.1, 0.11, 0.1), seg=20, rings=12),
            add('box', 'crest', M['plate'], (0, 0.01, 1.02), scale=(0.025, 0.14, 0.03), bevel=0.01)]
    parts.append(join('body', body, (0, 0, 0)))
    parts.append(add('box', 'eye_a', M['eye'], (0, -0.105, 0.945), scale=(0.15, 0.03, 0.035), bevel=0.01))
    for i, x in enumerate((-0.25, 0.25)):
        arm = [add('sph', 'pad', M['plate'], (x, 0, 0.84), scale=(0.08, 0.08, 0.06)),
               add('cone', 'upper', M['armor'], (x, 0, 0.74), scale=(1, 1, 0.18), r1=0.04, r2=0.05),
               add('cone', 'fore', M['armor'], (x, -0.02, 0.57), scale=(1, 1, 0.17), r1=0.035, r2=0.042),
               add('sph', 'hand', M['plate'], (x, -0.03, 0.47), scale=(0.04, 0.04, 0.04))]
        if i == 1:
            arm += [add('box', 'rifle', M['armor'], (x, -0.15, 0.5), scale=(0.05, 0.32, 0.06), bevel=0.01),
                    add('cyl', 'barrel', M['plate'], (x, -0.36, 0.51), rot=(R(90), 0, 0), scale=(0.015, 0.015, 0.12)),
                    add('box', 'rstripe', M['neon'], (x, -0.15, 0.534), scale=(0.052, 0.2, 0.01))]
        parts.append(join(f'arm{i}', arm, (x, 0, 0.84)))
    return parts


def hound(M):
    body = [add('box', 'body', M['armor'], (0, 0, 0.62), scale=(0.34, 0.8, 0.26), bevel=0.06),
            add('box', 'spine', M['neon'], (0, 0.02, 0.756), scale=(0.03, 0.66, 0.015))]
    body += [add('box', 'plate', M['plate'], (0, -0.25 + i * 0.25, 0.765), scale=(0.28, 0.14, 0.04), bevel=0.02) for i in range(3)]
    body += [add('sph', 'chest', M['armor'], (0, -0.36, 0.6), scale=(0.18, 0.18, 0.17)),
             add('cyl', 'neck', M['plate'], (0, -0.47, 0.72), rot=(R(50), 0, 0), scale=(0.07, 0.07, 0.18)),
             add('box', 'head', M['armor'], (0, -0.6, 0.8), scale=(0.24, 0.3, 0.18), bevel=0.05),
             add('box', 'snout', M['armor'], (0, -0.78, 0.76), scale=(0.16, 0.16, 0.1), bevel=0.03),
             add('box', 'jaw', M['plate'], (0, -0.7, 0.68), scale=(0.14, 0.22, 0.05), bevel=0.015),
             add('cone', 'ear', M['plate'], (-0.08, -0.55, 0.93), scale=(1, 1, 0.12), r1=0.04, v=4),
             add('cone', 'ear', M['plate'], (0.08, -0.55, 0.93), scale=(1, 1, 0.12), r1=0.04, v=4),
             add('cone', 'tail', M['armor'], (0, 0.52, 0.78), rot=(R(-50), 0, 0), scale=(1, 1, 0.35), r1=0.03, r2=0.01),
             add('sph', 'tailtip', M['neon'], (0, 0.65, 0.9), scale=(0.025, 0.025, 0.025))]
    parts = [join('body', body, (0, 0, 0))]
    parts += [add('box', 'eye_a', M['eye'], (-0.07, -0.752, 0.83), scale=(0.06, 0.02, 0.025)),
              add('box', 'eye_b', M['eye'], (0.07, -0.752, 0.83), scale=(0.06, 0.02, 0.025))]
    for i, (x, y) in enumerate(((-0.15, -0.3), (0.15, -0.3), (-0.15, 0.3), (0.15, 0.3))):
        leg = [add('cone', 'thigh', M['armor'], (x, y, 0.42), scale=(1, 1, 0.26), r1=0.05, r2=0.07),
               add('cone', 'shin', M['plate'], (x, y + 0.04, 0.2), scale=(1, 1, 0.26), r1=0.03, r2=0.045),
               add('box', 'paw', M['armor'], (x, y - 0.02, 0.03), scale=(0.08, 0.11, 0.05), bevel=0.015)]
        parts.append(join(f'leg{i}', leg, (x, y, 0.55)))
    return parts


def brute(M):
    parts = []
    for i, x in enumerate((-0.2, 0.2)):
        leg = [add('cone', 'thigh', M['armor'], (x, 0, 0.3), scale=(1, 1, 0.18), r1=0.1, r2=0.12),
               add('cone', 'shin', M['armor'], (x, 0, 0.14), scale=(1, 1, 0.16), r1=0.09, r2=0.1),
               add('box', 'foot', M['plate'], (x, -0.03, 0.03), scale=(0.2, 0.28, 0.06), bevel=0.02)]
        parts.append(join(f'leg{i}', leg, (x, 0, 0.4)))
    body = [add('box', 'pelvis', M['armor'], (0, 0, 0.42), scale=(0.5, 0.28, 0.12), bevel=0.03),
            add('box', 'torso', M['armor'], (0, 0.02, 0.66), scale=(0.86, 0.5, 0.42), bevel=0.08),
            add('box', 'chest', M['plate'], (0, -0.24, 0.66), scale=(0.6, 0.08, 0.26), bevel=0.03),
            add('box', 'head', M['armor'], (0, -0.12, 0.92), scale=(0.2, 0.18, 0.14), bevel=0.04)]
    body += [add('box', 'vent', M['neon'], (-0.16 + i * 0.16, -0.285, 0.58), scale=(0.1, 0.01, 0.025)) for i in range(3)]
    for x in (-0.3, 0.3):
        body += [add('cyl', 'cannon', M['plate'], (x, -0.08, 0.98), rot=(R(90), 0, 0), scale=(0.06, 0.06, 0.4)),
                 add('torus', 'muzzle', M['neon'], (x, -0.29, 0.98), rot=(R(90), 0, 0), R=0.05, r=0.012, seg=16)]
    parts.append(join('body', body, (0, 0, 0)))
    parts += [add('box', 'eye_a', M['eye'], (0, -0.215, 0.93), scale=(0.16, 0.02, 0.03)),
              add('sph', 'eye_b', M['eye'], (0, -0.28, 0.72), scale=(0.07, 0.03, 0.07))]
    for i, x in enumerate((-0.52, 0.52)):
        sx = 1 if x > 0 else -1
        arm = [add('sph', 'shoulder', M['plate'], (x - sx * 0.04 + sx * 0.04, 0, 0.84), scale=(0.18, 0.18, 0.14)),
               add('cone', 'upper', M['armor'], (x + sx * 0.03, 0, 0.66), scale=(1, 1, 0.3), r1=0.1, r2=0.12),
               add('cone', 'fore', M['armor'], (x + sx * 0.04, -0.03, 0.4), scale=(1, 1, 0.26), r1=0.12, r2=0.14),
               add('box', 'fist', M['plate'], (x + sx * 0.04, -0.05, 0.22), scale=(0.24, 0.22, 0.2), bevel=0.05),
               add('box', 'knuckles', M['neon'], (x + sx * 0.04, -0.165, 0.24), scale=(0.2, 0.01, 0.03))]
        parts.append(join(f'arm{i}', arm, (x, 0, 0.84)))
    return parts


def colossus(M):
    parts = []
    for i, x in enumerate((-0.13, 0.13)):
        leg = [add('box', 'foot', M['plate'], (x, -0.03, 0.015), scale=(0.16, 0.24, 0.03), bevel=0.008),
               add('cone', 'shin', M['armor'], (x, 0, 0.15), scale=(1, 1, 0.24), r1=0.05, r2=0.06),
               add('sph', 'knee', M['plate'], (x, -0.01, 0.27), scale=(0.055, 0.055, 0.055)),
               add('cone', 'thigh', M['armor'], (x, 0, 0.385), scale=(1, 1, 0.23), r1=0.055, r2=0.065),
               add('box', 'kneelight', M['neon'], (x, -0.064, 0.27), scale=(0.03, 0.005, 0.012))]
        parts.append(join(f'leg{i}', leg, (x, 0, 0.5)))
    body = [add('box', 'pelvis', M['armor'], (0, 0, 0.52), scale=(0.36, 0.2, 0.07), bevel=0.01),
            add('box', 'tower', M['armor'], (0, 0, 0.71), scale=(0.42, 0.28, 0.3), bevel=0.02),
            add('box', 'head', M['armor'], (0, 0, 0.92), scale=(0.18, 0.15, 0.1), bevel=0.02),
            add('cyl', 'antenna', M['plate'], (0.06, 0, 1.0), scale=(0.005, 0.005, 0.08), v=6)]
    # Five floor bands with lit windows: the giant reads as a 5-story building.
    for f in range(5):
        z = 0.58 + f * 0.06
        body.append(add('box', 'band', M['neon'], (0, 0, z), scale=(0.43, 0.29, 0.008)))
        for x in (-0.15, -0.05, 0.05, 0.15):
            body.append(add('box', 'window', M['neon'], (x, -0.142, z + 0.03), scale=(0.04, 0.005, 0.02)))
    parts.append(join('body', body, (0, 0, 0)))
    parts += [add('box', 'eye_a', M['eye'], (0, -0.077, 0.925), scale=(0.15, 0.02, 0.025)),
              add('sph', 'eye_b', M['eye'], (0.06, 0, 1.045), scale=(0.014, 0.014, 0.014))]
    for i, x in enumerate((-0.28, 0.28)):
        arm = [add('box', 'plate', M['plate'], (x, 0, 0.875), scale=(0.16, 0.18, 0.06), bevel=0.01),
               add('box', 'upper', M['armor'], (x, 0, 0.75), scale=(0.08, 0.08, 0.22), bevel=0.01),
               add('cyl', 'cannon', M['armor'], (x, -0.1, 0.62), rot=(R(90), 0, 0), scale=(0.035, 0.035, 0.3)),
               add('torus', 'muzzle', M['neon'], (x, -0.25, 0.62), rot=(R(90), 0, 0), R=0.035, r=0.008, seg=16)]
        parts.append(join(f'arm{i}', arm, (x, 0, 0.86)))
    return parts


def mite(M):
    body = [add('sph', 'body', M['armor'], (0, 0, 0.5), scale=(0.3, 0.36, 0.22), seg=20, rings=12),
            add('sph', 'shell', M['plate'], (0, 0.03, 0.56), scale=(0.31, 0.33, 0.18), seg=20, rings=12),
            add('torus', 'ring', M['neon'], (0, 0, 0.5), scale=(1, 1.18, 1), R=0.3, r=0.015, seg=32),
            add('sph', 'head', M['armor'], (0, -0.36, 0.5), scale=(0.14, 0.14, 0.14)),
            add('cone', 'mandible', M['plate'], (-0.05, -0.5, 0.44), rot=(R(90), 0, 0), scale=(1, 1, 0.1), r1=0.025),
            add('cone', 'mandible', M['plate'], (0.05, -0.5, 0.44), rot=(R(90), 0, 0), scale=(1, 1, 0.1), r1=0.025)]
    for y in (-0.15, 0, 0.15):
        for sx in (-1, 1):
            body.append(add('cyl', 'leg', M['plate'], (sx * 0.3, y, 0.36), rot=(0, R(sx * 40), 0), scale=(0.015, 0.015, 0.25), v=6))
    parts = [join('body', body, (0, 0, 0)),
             add('sph', 'eye_a', M['eye'], (-0.07, -0.47, 0.53), scale=(0.05, 0.05, 0.05)),
             add('sph', 'eye_b', M['eye'], (0.07, -0.47, 0.53), scale=(0.05, 0.05, 0.05))]
    for i, sx in enumerate((-1, 1)):
        w = add('sph', 'wing', M['wing'], (sx * 0.22, 0.05, 0.74), scale=(0.2, 0.09, 0.01))
        parts.append(join(f'rotor_{"ab"[i]}', [w], (sx * 0.05, 0.05, 0.74)))
    return parts


def wasp(M):
    body = [add('sph', 'fuselage', M['armor'], (0, 0, 0.5), scale=(0.16, 0.36, 0.12), seg=20, rings=12),
            add('cone', 'tail', M['armor'], (0, 0.45, 0.5), rot=(R(-90), 0, 0), scale=(1, 1, 0.3), r1=0.06),
            add('cone', 'stinger', M['neon'], (0, 0.66, 0.5), rot=(R(-90), 0, 0), scale=(1, 1, 0.12), r1=0.02),
            add('box', 'arms', M['plate'], (0, -0.02, 0.58), scale=(0.9, 0.06, 0.04), bevel=0.015),
            add('cyl', 'gun', M['plate'], (0, -0.3, 0.4), rot=(R(90), 0, 0), scale=(0.02, 0.02, 0.2))]
    for x in (-0.45, 0.45):
        body += [add('torus', 'duct', M['armor'], (x, -0.02, 0.6), R=0.17, r=0.025, seg=24),
                 add('torus', 'ductglow', M['neon'], (x, -0.02, 0.63), R=0.17, r=0.008, seg=24)]
    parts = [join('body', body, (0, 0, 0)),
             add('sph', 'eye_a', M['eye'], (0, -0.28, 0.55), scale=(0.09, 0.1, 0.05))]
    for i, x in enumerate((-0.45, 0.45)):
        blades = [add('box', 'blade', M['wing'], (x, -0.02, 0.6), scale=(0.3, 0.03, 0.005)),
                  add('box', 'blade', M['wing'], (x, -0.02, 0.6), scale=(0.03, 0.3, 0.005))]
        parts.append(join(f'rotor_{"ab"[i]}', blades, (x, -0.02, 0.6)))
    return parts


def rift(M):
    """Portal rift, 1 unit across, lying flat. The game scales it to the printed marker."""
    parts = [add('torus', 'ring', M['neon'], (0, 0, 0.01), R=0.5, r=0.03, seg=48),
             add('torus', 'inner', M['eye'], (0, 0, 0.01), R=0.42, r=0.012, seg=48),
             add('cyl', 'core', M['core'], (0, 0, 0.004), scale=(0.41, 0.41, 0.008), v=48)]
    parts[2].name = 'core'
    shards = []
    for i in range(10):
        a = i / 10 * math.tau
        shards.append(add('cone', 'shard', M['armor'], (math.cos(a) * 0.5, math.sin(a) * 0.5, 0.1),
                          rot=(0, R(25), a), scale=(1, 1, 0.25), r1=0.05, v=5))
        shards.append(add('sph', 'tip', M['neon'], (math.cos(a) * 0.56, math.sin(a) * 0.56, 0.22), scale=(0.015, 0.015, 0.015)))
    parts.append(join('shards', shards, (0, 0, 0)))
    cracks = [add('box', 'crack', M['neon'], (math.cos(a) * 0.75, math.sin(a) * 0.75, 0.002), rot=(0, 0, a), scale=(0.4, 0.015, 0.004))
              for a in [i / 8 * math.tau + 0.2 for i in range(8)]]
    parts.append(join('cracks', cracks, (0, 0, 0)))
    return parts


def drone(M):
    """Drone sentry from Mark's own scan (meters, front = -Y), plus spinning props and three weapon pods."""
    bpy.ops.wm.stl_import(filepath=str(SCAN))
    s = bpy.context.selected_objects[0]
    s.scale = (0.001, 0.001, 0.001)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    # Center on X/Y, bottom on Z = 0.
    xs = [v.co.x for v in s.data.vertices]
    ys = [v.co.y for v in s.data.vertices]
    zs = [v.co.z for v in s.data.vertices]
    off = ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(zs))
    for v in s.data.vertices:
        v.co.x -= off[0]; v.co.y -= off[1]; v.co.z -= off[2]
    s.data.update()
    dec = s.modifiers.new('decimate', 'DECIMATE')
    dec.ratio = 8000 / max(1, len(s.data.polygons))
    bpy.context.view_layer.objects.active = s
    bpy.ops.object.modifier_apply(modifier=dec.name)
    s.name = 'body'
    s.data.materials.clear()
    s.data.materials.append(M['armor'])
    smooth(s, 0.6)
    h = max(zs) - min(zs)
    parts = [s]
    # Props sit in the four corner ducts (measured from the scan's top view).
    hubs = [(-0.045, -0.034), (0.045, -0.034), (-0.045, 0.035), (0.045, 0.035)]
    for i, (x, y) in enumerate(hubs):
        p = add('cyl', 'prop', M['wing'], (x, y, h * 0.55), scale=(0.019, 0.019, 0.002), v=24)
        parts.append(join(f'rotor_{i}', [p], (x, y, h * 0.55)))
    parts.append(add('sph', 'eye_a', M['eye'], (0, -0.06, h * 0.55), scale=(0.006, 0.004, 0.006)))
    # Weapon pods: the game shows the one that matches the drone type.
    scout = [add('sph', 'sensor', M['plate'], (0, -0.02, -0.006), scale=(0.014, 0.014, 0.012)),
             add('sph', 'lens', M['neon'], (0, -0.033, -0.008), scale=(0.006, 0.004, 0.006))]
    parts.append(join('pod_scout', scout, (0, -0.02, 0)))
    guard = [add('torus', 'shield', M['neon'], (0, 0, h * 0.5), R=0.105, r=0.003, seg=48)]
    parts.append(join('pod_guardian', guard, (0, 0, h * 0.5)))
    strike = []
    for x in (-0.012, 0.012):
        strike += [add('cyl', 'gun', M['plate'], (x, -0.03, -0.006), rot=(R(90), 0, 0), scale=(0.005, 0.005, 0.07)),
                   add('sph', 'tip', M['neon'], (x, -0.066, -0.006), scale=(0.005, 0.005, 0.005))]
    strike.append(add('box', 'mount', M['armor'], (0, -0.015, -0.002), scale=(0.04, 0.03, 0.008), bevel=0.002))
    parts.append(join('pod_striker', strike, (0, -0.015, 0)))
    return parts


# ---------- previews (Cycles on CPU) ----------
def preview(name, objs, dark):
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.cycles.device = 'CPU'
    scn.cycles.samples = 16
    scn.cycles.use_denoising = True
    scn.render.resolution_x, scn.render.resolution_y = 400, 300
    w = bpy.data.worlds.new('w') if not scn.world else scn.world
    scn.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.02, 0.02, 0.035, 1) if dark else (0.85, 0.85, 0.9, 1)
    bg.inputs['Strength'].default_value = 1.0
    xs, ys, zs = [], [], []
    for o in objs:
        if o.type == 'MESH':
            for c in o.bound_box:
                v = o.matrix_world @ __import__('mathutils').Vector(c)
                xs.append(v.x); ys.append(v.y); zs.append(v.z)
    cx, cy, cz = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2
    size = max(max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))
    if 'cam' not in bpy.data.objects:
        bpy.ops.object.camera_add()
        bpy.context.active_object.name = 'cam'
        bpy.ops.object.light_add(type='SUN')
        sun = bpy.context.active_object
        sun.name = 'sun'
        sun.data.energy = 3
        sun.rotation_euler = (R(50), R(10), R(-40))
    cam = bpy.data.objects['cam']
    d = size * 2.2
    cam.location = (cx + d * 0.6, cy - d * 0.8, cz + d * 0.45)
    direction = __import__('mathutils').Vector((cx, cy, cz)) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scn.camera = cam
    PREV.mkdir(parents=True, exist_ok=True)
    scn.render.filepath = str(PREV / f'{name}_{"dark" if dark else "light"}.png')
    bpy.ops.render.render(write_still=True)


BUILDERS = {'mite': mite, 'wasp': wasp, 'hound': hound, 'trooper': trooper, 'brute': brute,
            'colossus': colossus, 'drone': drone, 'rift': rift}

if __name__ == '__main__':
    only = [a for a in sys.argv[2:]] or list(BUILDERS)
    for name in only:
        reset()
        M = mats()
        parts = BUILDERS[name](M)
        r = root(name, parts)
        export(r, name)
        for dark in (True, False):
            preview(name, parts, dark)
