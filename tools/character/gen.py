"""Genera renders del personaje RPG con Blender 4.5 LTS + MPFB 2, sin interfaz.

Uso (ver README.md de esta carpeta para la instalación):
  C:/Users/Equipo/tools/blender-4.5/blender.exe -b --python tools/character/gen.py -- <spec.json> <carpeta_salida>

El spec describe una lista de renders; cada uno se arma en una escena limpia, así que el
resultado depende solo del spec (reproducible). Claves principales:
  fat, muscle        0..1, ejes independientes (constitución / fuerza)
  phenotype          gender (0 mujer .. 1 hombre), age_years, race{...}, height, proportions
  assets             skin, hair, eyebrows, eyes_material, clothes[]  (recursos CC0 de MakeHuman)
  gi                 null = sin karategi; {belt:[r,g,b], loose, sleeve, pant_len, v_depth, ...}
  style              "toon" (ilustrado, EEVEE + Line Art) o realista (Cycles)
  camera             "full" | "bust"
"""
import bpy, sys, os, json, math
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
SPEC, OUT = argv[0], argv[1]
os.makedirs(OUT, exist_ok=True)

from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.objectservice import ObjectService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

# MPFB crea las shape keys con tope 1.0; para cuerpos más extremos (panza) permitimos hasta 3.
_orig_ts2sk = TargetService.target_string_to_shape_key
def _ts2sk(*a, **k):
    sk = _orig_ts2sk(*a, **k)
    sk.slider_max = 3.0
    return sk
TargetService.target_string_to_shape_key = staticmethod(_ts2sk)

DEFAULT_ASSETS = {
    "eyes": "high-poly.mhclo", "eyes_material": "brown",
    "eyebrows": "eyebrow001.mhclo", "eyelashes": "eyelashes01.mhclo",
    "teeth": "teeth_base.mhclo", "tongue": "",
    "hair": "short02.mhclo",
    "skin": "young_caucasian_male.mhmat",
    "clothes": ["cortu_jeans_shorts.mhclo"],
}


def clear_scene():
    bpy.ops.wm.read_homefile(use_empty=True)


def age_value(years):
    # MakeHuman: 0 -> 1 año, 0.1875 -> 11, 0.5 -> 25, 1 -> 90
    if years <= 25:
        return 0.1875 + (years - 11) / (25 - 11) * (0.5 - 0.1875)
    return 0.5 + (years - 25) / (90 - 25) * 0.5


def physique_targets(fat, mus):
    """Dos ejes independientes: grasa (constitución) y músculo (fuerza), 0..1.
    Combina las macros de MakeHuman con deformaciones locales CC0 del propio MPFB."""
    lean = 1 - fat
    t = {}
    def both(name, v):
        if v > 0.001:
            t["l-" + name] = v; t["r-" + name] = v
    def one(name, v):
        if v > 0.001:
            t[name] = v
    one("torso-muscle-pectoral-incr", 0.9 * mus)
    one("torso-muscle-dorsi-incr", 0.8 * mus)
    both("upperarm-shoulder-muscle-incr", 0.9 * mus)
    both("upperarm-muscle-incr", 0.9 * mus)
    both("lowerarm-muscle-incr", 0.6 * mus)
    both("upperleg-muscle-incr", 0.7 * mus * (1 - 0.4 * fat))
    both("lowerleg-muscle-incr", 0.6 * mus)
    one("stomach-tone-incr", mus * lean)
    one("measure-shoulder-dist-incr", 0.5 * mus)
    one("measure-waist-circ-decr", 0.4 * mus * lean)
    # Grasa: crece primero la panza, después todo lo demás (curva no lineal: f2 pesa en los extremos)
    belly = max(0.0, fat - 0.2) / 0.8
    f2 = fat * fat
    one("stomach-pregnant-incr", 1.9 * belly ** 1.3)
    one("measure-waist-circ-incr", 1.0 * fat)
    one("torso-scale-depth-incr", 0.5 * f2)
    one("measure-hips-circ-incr", 0.4 * f2)
    one("hip-scale-horiz-incr", 0.25 * f2)
    one("buttocks-volume-incr", 0.4 * f2)
    one("measure-bust-circ-incr", 0.35 * f2)
    one("head-fat-incr", 0.75 * f2)
    one("measure-neck-circ-incr", 0.6 * f2)
    one("neck-scale-horiz-incr", 0.35 * mus + 0.3 * f2)
    both("cheek-volume-incr", 0.6 * f2)
    both("upperarm-fat-incr", 0.9 * fat)
    both("lowerarm-fat-incr", 0.5 * fat)
    both("upperleg-fat-incr", 0.7 * fat * (1 - 0.4 * mus))
    both("lowerleg-fat-incr", 0.4 * fat)
    macro = {"weight": 0.42 + 0.58 * fat, "muscle": 0.35 + 0.65 * mus}
    return macro, t


FACE_PRESETS = {
    "neutral": {},
    # Concentración: cejas bajas, mirada atenta, labios firmes
    "focus": {"eyebrows-left-down": 0.4, "eyebrows-right-down": 0.4, "eye-left-slit": 0.22,
              "eye-right-slit": 0.22, "mouth-compression": 0.3},
    "kiai": {"eyebrows-left-down": 0.6, "eyebrows-right-down": 0.6, "mouth-open": 0.55,
             "mouth-retraction": 0.3, "nose-compression": 0.3},
}
# Rasgos más definidos (adulto, mandíbula marcada); se escalan con face_define 0..1
DEFINE_MALE = {"l-eye-scale-incr": 0.3, "r-eye-scale-incr": 0.3, "chin-width-incr": 0.35, "chin-prominent-incr": 0.3, "head-square": 0.35,
               "chin-bones-incr": 0.3, "eyebrows-trans-down": 0.25}
DEFINE_FEMALE = {"l-eye-scale-incr": 0.35, "r-eye-scale-incr": 0.35, "chin-prominent-incr": 0.15, "head-oval": 0.3, "eyebrows-trans-down": 0.15}


def build_human(r):
    ph = {"gender": 1.0, "age": age_value(38), "muscle": 0.5, "weight": 0.5,
          "proportions": 0.5, "height": 0.5, "cupsize": 0.5, "firmness": 0.5,
          "race": {"asian": 0.0, "caucasian": 1.0, "african": 0.0}}
    p = dict(r.get("phenotype", {}))
    if "age_years" in p:
        ph["age"] = age_value(p.pop("age_years"))
    race = p.pop("race", None)
    ph.update(p)
    if race:
        ph["race"] = race
    extra = {}
    if "fat" in r or "muscle" in r:
        macro, extra = physique_targets(r.get("fat", 0.5), r.get("muscle", 0.3))
        ph.update(macro)
    a = dict(DEFAULT_ASSETS); a.update(r.get("assets", {}))
    info = HumanService._create_default_human_info_dict()
    info["phenotype"] = ph
    info["rig"] = "default"
    for k in ["eyes", "eyebrows", "eyelashes", "teeth", "tongue", "hair"]:
        info[k] = a.get(k, "")
    info["clothes"] = list(a.get("clothes", []))
    info["skin_mhmat"] = a["skin"]
    info["skin_material_type"] = r.get("skin_type", "ENHANCED_SSS")
    info["eyes_material_type"] = "MAKESKIN"
    fd = r.get("face_define", 0.8)
    for k, v in (DEFINE_MALE if ph["gender"] > 0.5 else DEFINE_FEMALE).items():
        extra[k] = v * fd
    extra.update(FACE_PRESETS.get(r.get("face", "focus"), {}))
    extra.update(r.get("targets", {}))
    info["targets"] = [{"target": t, "value": v} for t, v in extra.items()]
    settings = HumanService.get_default_deserialization_settings()
    settings["subdiv_levels"] = r.get("subdiv", 1)
    body = HumanService.deserialize_from_dict(info, settings)
    return body


def rot_bone_world(arm, name, axis, deg):
    pb = arm.pose.bones.get(name)
    if not pb:
        return
    head = (arm.matrix_world @ pb.matrix).to_translation()
    R = (Matrix.Translation(head) @ Matrix.Rotation(math.radians(deg), 4, axis)
         @ Matrix.Translation(-head))
    pb.matrix = arm.matrix_world.inverted() @ R @ arm.matrix_world @ pb.matrix
    bpy.context.view_layer.update()


# ---------------------------------------------------------------- poses
def aim_bone(arm, name, direction):
    """Rota un hueso (alrededor de su cabeza) para que apunte a una dirección del mundo.
    Convención: el personaje mira hacia -Y, su izquierda es +X, arriba es +Z."""
    pb = arm.pose.bones.get(name)
    if not pb:
        return
    mw = arm.matrix_world
    h = mw @ (pb.matrix @ Vector((0, 0, 0)))
    t = mw @ (pb.matrix @ Vector((0, pb.length, 0)))
    q = (t - h).normalized().rotation_difference(Vector(direction).normalized())
    R = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h)
    pb.matrix = mw.inverted() @ R @ mw @ pb.matrix
    bpy.context.view_layer.update()


def bone_dir(arm, name):
    pb = arm.pose.bones[name]; mw = arm.matrix_world
    return ((mw @ (pb.matrix @ Vector((0, pb.length, 0)))) - (mw @ (pb.matrix @ Vector((0, 0, 0))))).normalized()


def _mx(v):
    return (-v[0], v[1], v[2])


# Direcciones (x = izquierda del personaje, -y = adelante, z = arriba). R se espeja de L si falta.
POSES = {
    # Yoi (preparado): puños cerrados delante del cinturón, brazos apenas flexionados
    "yoi": {"upperarm.L": (0.20, -0.22, -1.0), "lowerarm.L": (-0.22, -0.92, -0.32),
            "upperleg.L": (0.10, 0.0, -1.0), "lowerleg.L": (0.10, 0.02, -1.0)},
    # Kamae de kumite Kyokushin, guardia izquierda: puños a la altura del mentón, codos abajo
    "kamae": {"upperarm.L": (0.22, -0.62, -0.75), "lowerarm.L": (-0.18, -0.55, 0.82),
              "upperarm.R": (-0.28, -0.25, -0.93), "lowerarm.R": (0.38, -0.62, 0.68),
              "upperleg.L": (0.10, -0.30, -0.95), "lowerleg.L": (0.08, 0.06, -1.0),
              "upperleg.R": (-0.12, 0.26, -0.96), "lowerleg.R": (-0.10, 0.30, -0.95),
              "spine": (0.0, -0.06, 1.0)},
    # Kiba-dachi (jinete): piernas abiertas y flexionadas, puños en la cadera (hikite)
    "kiba": {"upperarm.L": (0.16, 0.38, -0.91), "lowerarm.L": (-0.05, -1.0, 0.08),
             "upperleg.L": (0.55, -0.35, -0.75), "lowerleg.L": (0.12, 0.25, -1.0)},
}

CHAINS = {"upperarm": ("upperarm01", "upperarm02"), "lowerarm": ("lowerarm01", "lowerarm02", "wrist"),
          "upperleg": ("upperleg01", "upperleg02"), "lowerleg": ("lowerleg01", "lowerleg02")}


def apply_pose(arm, name, r):
    spec = dict(POSES[name]); spec.update({k: tuple(v) for k, v in r.get("pose_override", {}).items()})
    feet = {s: bone_dir(arm, "foot." + s) for s in "LR"}
    head = {b: bone_dir(arm, b) for b in ("neck01", "head")}
    if "spine" in spec:
        for b in ("spine02", "spine01"):
            aim_bone(arm, b, spec["spine"])
    for part in ("upperarm", "lowerarm", "upperleg", "lowerleg"):
        for side in "LR":
            d = spec.get(f"{part}.{side}")
            if d is None:
                o = spec.get(f"{part}.{'L' if side == 'R' else 'R'}")
                if o is None:
                    continue
                d = _mx(o)
            for b in CHAINS[part]:
                aim_bone(arm, f"{b}.{side}", d)
    for s in "LR":
        aim_bone(arm, "foot." + s, feet[s])
    for b in ("neck01", "head"):
        aim_bone(arm, b, head[b])


def pose_relaxed(arm, r):
    # La pose de reposo del rig "default" ya tiene los brazos ~48° abajo (pose A)
    down = r.get("arm_down", 33)
    rot_bone_world(arm, "upperarm01.L", "Y", down)
    rot_bone_world(arm, "upperarm01.R", "Y", -down)
    fa = r.get("forearm", 0)
    if fa:
        rot_bone_world(arm, "lowerarm01.L", "X", fa)
        rot_bone_world(arm, "lowerarm01.R", "X", fa)


def curl_fingers(arm, amount):
    """Flexiona los dedos (rotación local X de cada falange). amount en grados para la 1.ª falange."""
    for side in ("L", "R"):
        for f in range(2, 6):
            for seg, k in ((1, 1.0), (2, 1.25), (3, 0.9)):
                pb = arm.pose.bones.get(f"finger{f}-{seg}.{side}")
                if pb:
                    pb.rotation_mode = "XYZ"
                    pb.rotation_euler.x = math.radians(amount * k * (0.85 + 0.1 * f))
        for seg in (2, 3):
            pb = arm.pose.bones.get(f"finger1-{seg}.{side}")
            if pb:
                pb.rotation_mode = "XYZ"
                pb.rotation_euler.x = math.radians(amount * 0.5)
    bpy.context.view_layer.update()


def find_armature(body):
    o = body
    while o.parent:
        o = o.parent
    return o if o.type == "ARMATURE" else None


def mesh_bbox(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    lo = Vector((1e9, 1e9, 1e9)); hi = -lo
    for o in objs:
        ev = o.evaluated_get(dg)
        for c in ev.bound_box:
            w = ev.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return lo, hi


def setup_render(r):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "OPTIX"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        sc.cycles.device = "GPU"
    except Exception as e:
        print("GPU no disponible", e)
    sc.cycles.samples = r.get("samples", 128)
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = r.get("size", [900, 1400])
    sc.render.film_transparent = r.get("transparent", False)
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = r.get("look", "AgX - High Contrast")
    sc.view_settings.exposure = r.get("exposure", -0.8)
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"


def add_area(name, loc, target, power, size, color=(1, 1, 1), spread=180):
    ld = bpy.data.lights.new(name, "AREA"); ld.energy = power; ld.size = size; ld.color = color
    o = bpy.data.objects.new(name, ld); bpy.context.scene.collection.objects.link(o)
    o.location = loc
    d = Vector(target) - Vector(loc)
    o.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    ld.spread = math.radians(spread)
    return o


def setup_stage(lo, hi, r):
    sc = bpy.context.scene
    h = hi.z - lo.z
    cz = lo.z + h * 0.5
    # Fondo: ciclorama oscuro (piso + curva + pared en una sola malla) y halo de luz detrás
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.01, 0.011, 0.014, 1); bg.inputs[1].default_value = 1.0
    import bmesh
    me = bpy.data.meshes.new("cyc"); bm = bmesh.new()
    prof = []
    R, back = 2.0, 3.2
    for i in range(0, 13):  # piso
        prof.append((-12 + i * (12 + back - R) / 12, 0.0))
    for i in range(1, 17):  # curva
        t = i / 16 * math.pi / 2
        prof.append((back - R + math.sin(t) * R, R - math.cos(t) * R))
    for i in range(1, 8):
        prof.append((back, R + i * 2.0))
    cols = []
    for x in (-14, 14):
        cols.append([bm.verts.new((x, y, lo.z + z)) for y, z in prof])
    for j in range(len(prof) - 1):
        bm.faces.new((cols[0][j], cols[1][j], cols[1][j + 1], cols[0][j + 1]))
    bm.to_mesh(me); bm.free()
    cyc = bpy.data.objects.new("cyc", me); sc.collection.objects.link(cyc)
    for poly in me.polygons: poly.use_smooth = True
    m = bpy.data.materials.new("cyc"); m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = r.get("backdrop", (0.018, 0.019, 0.023, 1))
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Specular IOR Level"].default_value = 0.15
    cyc.data.materials.append(m)
    # Luces: key cálida alta, fill fría muy suave, dos rim que recortan la silueta
    k = r.get("light", 1.0)
    add_area("key", (-3.4, -2.6, cz + 2.4), (0, 0, cz + 0.25), 150 * k, 1.2, (1.0, 0.9, 0.78), 55)
    add_area("fill", (3.6, -3.2, cz + 0.4), (0, 0, cz), 35 * k, 4.0, (0.75, 0.85, 1.0))
    add_area("rimL", (-2.2, 2.2, cz + 1.5), (0, 0, cz + 0.35), 220 * k, 0.6, (0.75, 0.85, 1.0), 70)
    add_area("rimR", (2.2, 2.2, cz + 1.3), (0, 0, cz + 0.35), 170 * k, 0.6, (1.0, 0.82, 0.62), 70)
    sd = bpy.data.lights.new("halo", "SPOT"); sd.energy = 300 * k; sd.spot_size = math.radians(48)
    sd.spot_blend = 1.0; sd.color = r.get("halo", (0.55, 0.62, 0.9)); sd.shadow_soft_size = 1.0
    so = bpy.data.objects.new("halo", sd); sc.collection.objects.link(so)
    so.location = (0, back - 1.2, lo.z + h * 1.9)
    so.rotation_euler = (Vector((0, back, lo.z + h * 0.7)) - so.location).to_track_quat("-Z", "Y").to_euler()
    # Cámara
    cam_d = bpy.data.cameras.new("cam"); cam_d.lens = r.get("lens", 70)
    cam = bpy.data.objects.new("cam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
    mode = r.get("camera", "full")
    yaw = math.radians(r.get("yaw", 18))
    if mode == "full":
        tz = lo.z + h * 0.52; dist = h * 2.25 * (70 / cam_d.lens) * 1.55
        cz_cam = lo.z + h * 0.55
    elif mode == "waist":
        tz = lo.z + h * 0.53; dist = h * 0.55 * (70 / cam_d.lens) * 1.55
        cz_cam = lo.z + h * 0.6
    elif mode == "face":
        tz = lo.z + h * 0.92; dist = h * 0.36 * (70 / cam_d.lens) * 1.55
        cz_cam = lo.z + h * 0.93
    else:  # busto
        tz = lo.z + h * 0.86; dist = h * 0.75 * (70 / cam_d.lens) * 1.55
        cz_cam = lo.z + h * 0.88
    cam.location = (math.sin(yaw) * dist, -math.cos(yaw) * dist, cz_cam)
    d = Vector((0, 0, tz)) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


# ---------------------------------------------------------------- karategi procedural
TOP_BONES = ("spine", "breast", "clavicle", "shoulder01", "upperarm", "lowerarm")
LEG_BONES = ("pelvis", "upperleg", "lowerleg", "root")


def _bone_seg(arm, name):
    pb = arm.pose.bones[name]
    return arm.matrix_world @ pb.head, arm.matrix_world @ pb.tail


def _t_along(p, a, b):
    ab = b - a
    return (p - a).dot(ab) / max(ab.length_squared, 1e-9)


def _flat_mat(name, color, r):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = 0.85
    m.diffuse_color = (*color, 1)
    return m


def _cut(bm, co, no, keep_fn=None):
    """Corta la malla con un plano y borra las caras del lado positivo (opcionalmente solo cerca de keep_fn)."""
    import bmesh
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, dist=1e-5)
    kill = []
    for f in bm.faces:
        c = f.calc_center_median()
        if (c - co).dot(no) > 0 and (keep_fn is None or keep_fn(f, c)):
            kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")


def _near_axis(a, b, rad):
    def f(c):
        t = _t_along(c, a, b)
        return -0.2 < t < 1.6 and (c - (a + (b - a) * t)).length < rad
    return f


_BODY_BVH = [None]


def _push_out(b2, offset_fn, frac=0.75):
    """Asegura que la tela quede por fuera del cuerpo: distancia mínima sobre la normal del cuerpo."""
    bvh = _BODY_BVH[0]
    if bvh is None:
        return
    for v in b2.verts:
        p, n, _, _ = bvh.find_nearest(v.co)
        if p is None:
            continue
        need = offset_fn(p) * frac
        d = (v.co - p).dot(n)
        if d < need:
            v.co = v.co + n * (need - d)


def _finish(b2, name, offset_fn, mat, smooth=8, thick=0.006, sub=2):
    import bmesh
    b2.normal_update()
    for v in b2.verts:
        v.co += v.normal * offset_fn(v.co)
    inner = [v for v in b2.verts if not v.is_boundary]
    for _ in range(smooth):
        bmesh.ops.smooth_vert(b2, verts=inner, factor=0.6, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    for _ in range(2):
        _push_out(b2, offset_fn)
        bmesh.ops.smooth_vert(b2, verts=inner, factor=0.3, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    _push_out(b2, offset_fn)
    m2 = bpy.data.meshes.new(name); b2.to_mesh(m2); b2.free()
    o = bpy.data.objects.new("Human." + name, m2); bpy.context.scene.collection.objects.link(o)
    for poly in m2.polygons: poly.use_smooth = True
    sol = o.modifiers.new("thick", "SOLIDIFY"); sol.thickness = thick; sol.offset = -1
    if sub:
        sb = o.modifiers.new("sub", "SUBSURF"); sb.levels = 1; sb.render_levels = sub
    o.data.materials.append(mat)
    return o


def build_gi(body, arm, r):
    import bmesh
    g = r.get("gi", {})
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(body.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    names = [vg.name for vg in body.vertex_groups]
    bones = set(arm.data.bones.keys())
    src = bmesh.new(); src.from_mesh(me)
    from mathutils.bvhtree import BVHTree
    _BODY_BVH[0] = BVHTree.FromBMesh(src)
    PART = src.verts.layers.int.new("part")  # 1/2 antebrazo L/R, 3/4 pantorrilla L/R, 0 resto
    dl = src.verts.layers.deform.active
    J = lambda n, end="head": (_bone_seg(arm, n)[0] if end == "head" else _bone_seg(arm, n)[1])
    el = {s: J("lowerarm01." + s) for s in "LR"}; wr = {s: J("wrist." + s) for s in "LR"}
    kn = {s: J("lowerleg01." + s) for s in "LR"}; an = {s: J("foot." + s) for s in "LR"}
    hip_z = J("upperleg01.L").z; neck_z = J("neck01").z
    crotch_z = hip_z - g.get("jacket_drop", 0.11)
    # clasificación por hueso dominante (solo grupos que son huesos)
    tag = {}
    for v in src.verts:
        best, bw = None, 0.0
        for i, w in v[dl].items():
            if w > bw and names[i] in bones:
                best, bw = names[i], w
        if not best:
            continue
        t = set()
        if best.startswith(TOP_BONES) or (best.startswith(LEG_BONES) and v.co.z > crotch_z - 0.05):
            t.add("top")
        if best.startswith(LEG_BONES):
            t.add("leg")
        if best.startswith("spine01") or best.startswith("spine02"):
            t.add("leg")  # el pantalón sube hasta la cintura, debajo de la chaqueta
        if "top" in t and not best.startswith(("upperarm", "lowerarm", "shoulder01", "clavicle")):
            t.add("trunk")
        tag[v.index] = t
        if best.startswith(("lowerarm", "wrist", "finger", "metacarpal")):
            v[PART] = 1 if best.endswith(".L") else 2
        elif best.startswith(("lowerleg", "foot", "toe")):
            v[PART] = 3 if best.endswith(".L") else 4

    def face_part(bm_, face):
        lay = bm_.verts.layers.int.get("part")
        cnt = {}
        for v in face.verts:
            cnt[v[lay]] = cnt.get(v[lay], 0) + 1
        return max(cnt, key=cnt.get)

    def subset(kind):
        b2 = src.copy(); b2.verts.ensure_lookup_table()
        kill = [f for f in b2.faces if not all(kind in tag.get(v.index, ()) for v in f.verts)]
        bmesh.ops.delete(b2, geom=kill, context="FACES")
        bmesh.ops.delete(b2, geom=[v for v in b2.verts if not v.link_faces], context="VERTS")
        return b2

    tops = [v.co.y for v in src.verts if "top" in tag.get(v.index, ())]
    torso_y = sum(tops) / max(1, len(tops))
    v_bottom = neck_z - g.get("v_depth", 0.25); v_w = g.get("v_width", 0.09)
    lap_w = g.get("lapel", 0.042)
    front = lambda c: c.y < torso_y - 0.01 and c.z > v_bottom - 0.02
    sleeve = g.get("sleeve", 0.3); hem = g.get("pant_len", 0.8)

    def bisect_v(bm_, xoff):
        for side in (1, -1):
            d = Vector((side * v_w, 0, neck_z - v_bottom))
            no = d.cross(Vector((0, 1, 0))).normalized()
            geom = list(bm_.verts) + list(bm_.edges) + list(bm_.faces)
            bmesh.ops.bisect_plane(bm_, geom=geom, plane_co=Vector((side * xoff, 0, v_bottom)), plane_no=no, dist=1e-5)
        geom = list(bm_.verts) + list(bm_.edges) + list(bm_.faces)
        bmesh.ops.bisect_plane(bm_, geom=geom, plane_co=Vector((0, 0, v_bottom)), plane_no=Vector((0, 0, 1)), dist=1e-5)

    base_t = g.get("loose", 0.02)
    color = g.get("color", (0.70, 0.70, 0.68))
    cloth = _flat_mat("gi_cloth", color, r)

    # Chaqueta
    jt = subset("top")
    _cut(jt, Vector((0, 0, crotch_z)), Vector((0, 0, -1)))
    for s in "LR":
        d = (wr[s] - el[s]); co = el[s] + d * sleeve
        want = 1 if s == "L" else 2
        near = _near_axis(el[s], wr[s], 0.13)
        _cut(jt, co, d.normalized(), lambda f, c, want=want, near=near: face_part(jt, f) == want and near(c))
    def in_v(c, extra=0.0):
        if not front(c) or c.z < v_bottom - 1e-4:
            return False
        return abs(c.x) < v_w * (c.z - v_bottom) / (neck_z - v_bottom) + extra
    bisect_v(jt, 0.0)
    bmesh.ops.delete(jt, geom=[f for f in jt.faces if in_v(f.calc_center_median())], context="FACES")
    bmesh.ops.delete(jt, geom=[v for v in jt.verts if not v.link_faces], context="VERTS")
    def top_off(c):
        t = base_t
        for s in "LR":
            tt = _t_along(c, el[s], wr[s])
            if 0 < tt < 1.1 and _near_axis(el[s], wr[s], 0.1)(c):
                t = max(t, base_t + 0.024 * min(1, tt / sleeve))
        return t
    top = _finish(jt, "gi_top", top_off, cloth)

    # Pantalón
    pt = subset("leg")
    _cut(pt, Vector((0, 0, hip_z + g.get("belt_up", 0.075) + 0.03)), Vector((0, 0, 1)))
    for s in "LR":
        d = (an[s] - kn[s]); co = kn[s] + d * hem
        want = 3 if s == "L" else 4
        near = _near_axis(kn[s], an[s], 0.16)
        _cut(pt, co, d.normalized(), lambda f, c, want=want, near=near: face_part(pt, f) == want and near(c))
    def leg_off(c):
        t = base_t + 0.006
        for s in "LR":
            tt = _t_along(c, kn[s], an[s])
            if 0 < tt < 1.1 and _near_axis(kn[s], an[s], 0.14)(c):
                t = max(t, base_t + 0.006 + 0.03 * min(1, tt / hem))
        return t
    pants = _finish(pt, "gi_pants", leg_off, cloth)

    # Solapa: banda entre la V y la V desplazada, más el cuello por detrás
    lp = subset("top")
    bisect_v(lp, 0.0); bisect_v(lp, lap_w)
    belt_z0 = hip_z + g.get("belt_up", 0.075)
    keep = set()
    slope = v_w / (neck_z - v_bottom)
    for f in lp.faces:
        c = f.calc_center_median()
        if c.y < torso_y - 0.01 and belt_z0 < c.z < v_bottom:
            # el panel izquierdo cruza en diagonal hacia la cadera derecha
            line = slope * (c.z - v_bottom)
            if line - 0.004 < c.x < line + lap_w:
                keep.add(f)
            continue
        if front(c):
            if c.z > v_bottom - 0.03 and not in_v(c) and in_v(c, lap_w):
                keep.add(f)
        elif c.z > neck_z - 0.04 and abs(c.x) < 0.1:
            keep.add(f)
    bmesh.ops.delete(lp, geom=[f for f in lp.faces if f not in keep], context="FACES")
    bmesh.ops.delete(lp, geom=[v for v in lp.verts if not v.link_faces], context="VERTS")
    lap = _finish(lp, "gi_lapel", lambda c: base_t + 0.011, cloth, smooth=1, thick=0.008)

    # Cinturón
    belt_z = hip_z + g.get("belt_up", 0.075)
    bt = subset("trunk")
    _cut(bt, Vector((0, 0, belt_z + 0.022)), Vector((0, 0, 1)))
    _cut(bt, Vector((0, 0, belt_z - 0.022)), Vector((0, 0, -1)))
    bcol = g.get("belt", (0.02, 0.02, 0.02))
    bmat = _flat_mat("belt", bcol, r)
    smat = _flat_mat("belt_stripe", g["stripe"], r) if g.get("stripe") else None
    belt = _finish(bt, "belt", lambda c: base_t + 0.013, bmat, smooth=2, thick=0.01, sub=1)
    ys = [ (belt.matrix_world @ v.co).y for v in belt.data.vertices if abs(v.co.x) < 0.03]
    front_y = min(ys) - 0.006
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=1, location=(0.0, front_y, belt_z))
    knot = bpy.context.object; knot.name = "Human.belt_knot"; knot.scale = (0.036, 0.016, 0.03)
    knot.data.materials.append(bmat)
    for i, sx in enumerate((-1, 1)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(sx * 0.032, front_y - 0.004, belt_z - 0.125))
        t = bpy.context.object; t.name = f"Human.belt_tail{i}"
        t.scale = (0.044, 0.009, 0.2); t.rotation_euler = (math.radians(-5), 0, math.radians(sx * 10))
        bv = t.modifiers.new("bev", "BEVEL"); bv.width = 0.003; bv.segments = 2
        t.data.materials.append(bmat)
        if g.get("stripe"):
            # barra Kyokushin: franja del color siguiente cerca de la punta
            bpy.context.view_layer.update()
            axis = t.matrix_world.to_3x3() @ Vector((0, 0, 1))
            c = t.location + axis * (-0.1 + 0.045)
            bpy.ops.mesh.primitive_cube_add(size=1, location=c)
            st = bpy.context.object; st.name = f"Human.belt_stripe{i}"
            st.scale = (0.046, 0.0105, 0.028); st.rotation_euler = t.rotation_euler
            st.data.materials.append(smat)
    src.free()
    return [top, pants, lap, belt]


# ---------------------------------------------------------------- estilo ilustrado
def _find_images(tree, out):
    for n in tree.nodes:
        if n.type == "TEX_IMAGE" and n.image:
            out.append(n)
        elif n.type == "GROUP" and n.node_tree:
            _find_images(n.node_tree, out)
    return out


def _base_image(mat):
    imgs = _find_images(mat.node_tree, []) if mat.use_nodes and mat.node_tree else []
    def score(n):
        nm = (n.name + " " + n.label + " " + n.image.name).lower()
        if any(k in nm for k in ("normal", "bump", "spec", "rough", "sss", "trans", "displ")):
            return 0
        return 2 if any(k in nm for k in ("diffuse", "color", "albedo", "base")) else 1
    imgs = sorted(imgs, key=score, reverse=True)
    return imgs[0].image if imgs and score(imgs[0]) > 0 else None


_AVG = {}
def _avg_color(img):
    """Color medio de la textura (solo píxeles opacos)."""
    if img.name in _AVG:
        return _AVG[img.name]
    import numpy as np
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32); img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)[:: 7]
    a = px[:, 3] > 0.5
    c = px[a, :3].mean(axis=0) if a.any() else px[:, :3].mean(axis=0)
    if img.colorspace_settings.name.lower().startswith("srgb"):
        c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    _AVG[img.name] = tuple(float(x) for x in c)
    return _AVG[img.name]


def toon_material(src, r, kind):
    img = _base_image(src)
    m = bpy.data.materials.new("toon_" + src.name); m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links; N.clear()
    out = N.new("ShaderNodeOutputMaterial")
    if img:
        tex = N.new("ShaderNodeTexImage"); tex.image = img
        base, alpha = tex.outputs["Color"], tex.outputs["Alpha"]
    else:
        rgb = N.new("ShaderNodeRGB"); c = src.diffuse_color
        rgb.outputs[0].default_value = (c[0], c[1], c[2], 1); base, alpha = rgb.outputs[0], None
    flat = r.get("flat_" + kind, r.get("flat", 0.0))
    if img and flat > 0:
        avg = _avg_color(img)
        fl = N.new("ShaderNodeMix"); fl.data_type = "RGBA"; fl.inputs["Factor"].default_value = flat
        L.new(base, fl.inputs[6]); fl.inputs[7].default_value = (*avg, 1)
        base = fl.outputs[2]
    tint = N.new("ShaderNodeMix"); tint.data_type = "RGBA"; tint.blend_type = "MULTIPLY"
    tint.inputs["Factor"].default_value = 1.0
    L.new(base, tint.inputs[6])
    tint.inputs[7].default_value = tuple(r.get("tint_" + kind, {"eyelashes": (0.25, 0.22, 0.22, 1), "eyebrows": (0.6, 0.55, 0.55, 1)}.get(kind, (1, 1, 1, 1))))
    base = tint.outputs[2]
    dif = N.new("ShaderNodeBsdfDiffuse"); s2r = N.new("ShaderNodeShaderToRGB")
    L.new(dif.outputs[0], s2r.inputs[0])
    bw = N.new("ShaderNodeRGBToBW"); L.new(s2r.outputs[0], bw.inputs[0])
    ramp = N.new("ShaderNodeValToRGB"); cr = ramp.color_ramp; cr.interpolation = "EASE"
    stops = r.get("toon_ramp", [(0.0, (0.30, 0.27, 0.40)), (0.06, (0.42, 0.38, 0.52)),
                                (0.16, (0.80, 0.74, 0.74)), (0.42, (1.0, 0.96, 0.9)), (1.0, (1.12, 1.07, 1.0))])
    cr.elements[0].position = stops[0][0]; cr.elements[0].color = (*stops[0][1], 1)
    cr.elements[1].position = stops[-1][0]; cr.elements[1].color = (*stops[-1][1], 1)
    for pos, col in stops[1:-1]:
        e = cr.elements.new(pos); e.color = (*col, 1)
    L.new(bw.outputs[0], ramp.inputs[0])
    ao = N.new("ShaderNodeAmbientOcclusion"); ao.inputs["Distance"].default_value = r.get("ao_dist", 0.06)
    aor = N.new("ShaderNodeMapRange"); aor.inputs[1].default_value = 0.0; aor.inputs[2].default_value = 1.0
    aor.inputs[3].default_value = r.get("ao_min", 0.25); aor.inputs[4].default_value = 1.0
    L.new(ao.outputs["AO"], aor.inputs[0])
    shade = N.new("ShaderNodeMix"); shade.data_type = "RGBA"; shade.blend_type = "MULTIPLY"; shade.inputs["Factor"].default_value = 1
    L.new(ramp.outputs[0], shade.inputs[6]); L.new(aor.outputs[0], shade.inputs[7])
    mul = N.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs["Factor"].default_value = 1
    L.new(base, mul.inputs[6]); L.new(shade.outputs[2], mul.inputs[7])
    # contraluz pintado (fresnel por bandas)
    lw = N.new("ShaderNodeLayerWeight"); lw.inputs[0].default_value = r.get("rim_blend", 0.35)
    rr = N.new("ShaderNodeValToRGB"); rr.color_ramp.interpolation = "EASE"
    rr.color_ramp.elements[0].position = 0.55; rr.color_ramp.elements[0].color = (0, 0, 0, 1)
    rr.color_ramp.elements[1].position = 0.8; rr.color_ramp.elements[1].color = (1, 1, 1, 1)
    L.new(lw.outputs["Facing"], rr.inputs[0])
    rimf = N.new("ShaderNodeMath"); rimf.operation = "MULTIPLY"
    L.new(rr.outputs[0], rimf.inputs[0]); L.new(ao.outputs["AO"], rimf.inputs[1])
    rim = N.new("ShaderNodeMix"); rim.data_type = "RGBA"; rim.blend_type = "ADD"
    L.new(rimf.outputs[0], rim.inputs["Factor"]); L.new(mul.outputs[2], rim.inputs[6])
    rc = r.get("rim_color", (0.45, 0.55, 0.85)); k = r.get("rim_strength", 0.35)
    rim.inputs[7].default_value = (rc[0] * k, rc[1] * k, rc[2] * k, 1)
    final = rim.outputs[2]
    if kind == "eyes":
        gl = N.new("ShaderNodeBsdfGlossy"); gl.inputs["Roughness"].default_value = 0.08
        g2r = N.new("ShaderNodeShaderToRGB"); L.new(gl.outputs[0], g2r.inputs[0])
        gbw = N.new("ShaderNodeRGBToBW"); L.new(g2r.outputs[0], gbw.inputs[0])
        gr = N.new("ShaderNodeValToRGB"); gr.color_ramp.interpolation = "CONSTANT"
        gr.color_ramp.elements[1].position = r.get("catchlight", 0.35)
        L.new(gbw.outputs[0], gr.inputs[0])
        hl = N.new("ShaderNodeMix"); hl.data_type = "RGBA"; hl.blend_type = "ADD"; hl.inputs["Factor"].default_value = 0.9
        L.new(final, hl.inputs[6]); L.new(gr.outputs[0], hl.inputs[7]); final = hl.outputs[2]
    em = N.new("ShaderNodeEmission"); L.new(final, em.inputs[0])
    if alpha is not None and kind in ("hair", "eyebrows", "eyelashes", "clothes", "eyes"):
        tr = N.new("ShaderNodeBsdfTransparent"); mix = N.new("ShaderNodeMixShader")
        L.new(alpha, mix.inputs[0]); L.new(tr.outputs[0], mix.inputs[1]); L.new(em.outputs[0], mix.inputs[2])
        L.new(mix.outputs[0], out.inputs[0])
    else:
        L.new(em.outputs[0], out.inputs[0])
    return m


def outline_material(r):
    m = bpy.data.materials.get("toon_outline")
    if m:
        return m
    m = bpy.data.materials.new("toon_outline"); m.use_nodes = True; m.use_backface_culling = True
    nt = m.node_tree; nt.nodes.clear()
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs[0].default_value = (*r.get("ink", (0.04, 0.03, 0.05)), 1)
    o = nt.nodes.new("ShaderNodeOutputMaterial"); nt.links.new(em.outputs[0], o.inputs[0])
    return m


def add_lineart(objs, r):
    col = bpy.data.collections.new("ink_src")
    bpy.context.scene.collection.children.link(col)
    for o in objs:
        col.objects.link(o)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.object.grease_pencil_add(type="LINEART_COLLECTION")
    gp = bpy.context.object
    m = gp.modifiers[0]
    m.source_type = "COLLECTION"; m.source_collection = col
    m.use_contour = True; m.use_crease = r.get("ink_crease", False); m.crease_threshold = math.radians(r.get("crease_deg", 120))
    m.use_intersection = False; m.use_material = False; m.use_edge_mark = False; m.use_loose = False
    m.radius = r.get("ink_radius", 0.0022)
    m.opacity = 1.0
    mat = gp.data.materials[0] if gp.data.materials else None
    if mat and mat.grease_pencil:
        mat.grease_pencil.color = (*r.get("ink", (0.05, 0.035, 0.05)), 1)
    return gp


def apply_toon(r):
    ink = []
    for o in list(bpy.data.objects):
        if o.type != "MESH" or not o.name.startswith("Human"):
            continue
        nm = o.name.lower()
        kind = "body"
        for k in ("eyebrow", "eyelash", "high-poly", "teeth", "tongue"):
            if k in nm:
                kind = {"eyebrow": "eyebrows", "eyelash": "eyelashes", "high-poly": "eyes"}.get(k, "mouth")
        if kind == "body" and o.name != "Human":
            kind = "hair" if any(h in nm for h in ("hair", "short0", "long0", "bob", "afro", "braid", "ponytail")) else "clothes"
        for slot in o.material_slots:
            if slot.material:
                slot.material = toon_material(slot.material, r, kind)
        if kind in r.get("ink_kinds", ("body", "clothes")):
            ink.append(o)
        if kind in ("body", "hair", "clothes") and r.get("outline_mode") == "hull":
            n = len(o.material_slots)
            o.data.materials.append(outline_material(r))
            sm = o.modifiers.new("ink", "SOLIDIFY")
            sm.thickness = -r.get("outline", 0.0035) * (0.7 if kind == "hair" else 1.0)
            sm.use_flip_normals = True; sm.use_rim = False; sm.material_offset = n
            sm.offset = 1.0
    if r.get("outline_mode", "lineart") == "lineart" and ink:
        add_lineart(ink, r)


def setup_eevee(r):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE_NEXT"
    sc.eevee.taa_render_samples = r.get("samples", 64)
    try:
        sc.eevee.use_shadows = True
    except Exception:
        pass


def render_one(r):
    clear_scene()
    body = build_human(r)
    arm = find_armature(body)
    if arm:
        bpy.context.view_layer.objects.active = arm
        bpy.ops.object.mode_set(mode="POSE")
        pose = r.get("pose", "relaxed")
        if pose == "relaxed":
            pose_relaxed(arm, r)
        elif pose in POSES:
            apply_pose(arm, pose, r)
        curl_fingers(arm, r.get("curl", 40 if pose == "relaxed" else 70))
        bpy.ops.object.mode_set(mode="OBJECT")
    if r.get("gi") is not None and arm:
        build_gi(body, arm, r)
    lo, hi = mesh_bbox([body])
    if r.get("frame_h"):  # encuadre fijo: permite comparar alturas entre personajes
        hi = Vector((hi.x, hi.y, lo.z + r["frame_h"]))
    setup_render(r)
    if r.get("style") == "toon":
        apply_toon(r)
        setup_eevee(r)
    setup_stage(lo, hi, r)
    path = os.path.join(OUT, r["name"] + ".png")
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    if r.get("belt_mask"):
        # Máscaras del cinturón (para recolorearlo en el navegador sin renderizar 11 versiones):
        # todo lo demás queda como "holdout" (recorta sin dibujarse), fondo y tinta ocultos.
        sc = bpy.context.scene
        sc.render.film_transparent = True
        groups = {"belt": lambda n: "belt" in n and "stripe" not in n, "stripe": lambda n: "belt_stripe" in n}
        for gname, inc in groups.items():
            for o in sc.objects:
                if o.type in ("LIGHT", "CAMERA"):
                    continue
                if o.type == "MESH" and o.name.startswith("Human"):
                    o.hide_render = False
                    o.is_holdout = not inc(o.name)
                else:
                    o.hide_render = True
            sc.render.filepath = os.path.join(OUT, f"{r['name']}.mask_{gname}.png")
            bpy.ops.render.render(write_still=True)
    if r.get("save_blend"):
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, r["name"] + ".blend"))
    print("RENDERED", path)


spec = json.load(open(SPEC, encoding="utf-8"))
base = spec.get("defaults", {})
for r in spec["renders"]:
    rr = json.loads(json.dumps(base)); rr.update(r)
    if "assets" in base and "assets" in r:
        a = dict(base["assets"]); a.update(r["assets"]); rr["assets"] = a
    render_one(rr)
