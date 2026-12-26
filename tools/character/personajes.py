"""Personajes elegibles del módulo RPG y armado de las imágenes de producción.

  python personajes.py spec [--solo ID] [--niveles 0,4] > specs/produccion.json
      genera el spec de Blender: por personaje, 5 niveles de grasa × 5 de músculo en pose kamae,
      con el cinturón en gris neutro y sus máscaras (el color se aplica en el navegador).
  python personajes.py empaquetar <carpeta_renders> <carpeta_destino>
      convierte cada render a WebP y junta las máscaras de cinturón y barra en un PNG
      (canal R = cinturón, canal G = barra), que es lo que lee js/rpgview.js.

Los niveles toman el centro de cada quinto del eje 0..1 (0,1 · 0,3 · 0,5 · 0,7 · 0,9), igual que
RPG.compute → appearance.fatLevel / muscleLevel.
"""
import json
import os
import sys

PERSONAJES = [
    {"id": "hombre", "nombre": "Hombre", "defecto": True,
     "phenotype": {"gender": 1.0, "age_years": 38},
     "assets": {"skin": "middleage_caucasian_male.mhmat", "hair": "short02.mhclo", "eyebrows": "eyebrow001.mhclo", "clothes": []}},
    {"id": "hombre-barba", "nombre": "Hombre con barba",
     "phenotype": {"gender": 1.0, "age_years": 40, "race": {"african": 0.6, "asian": 0.0, "caucasian": 0.4}},
     "assets": {"skin": "middleage_african_male.mhmat", "hair": "short04.mhclo", "eyebrows": "eyebrow002.mhclo", "clothes": ["wdg_scruffy_beard.mhclo"]}},
    {"id": "mujer", "nombre": "Mujer",
     "phenotype": {"gender": 0.0, "age_years": 36},
     "assets": {"skin": "middleage_caucasian_female.mhmat", "hair": "ponytail01.mhclo", "eyebrows": "eyebrow010.mhclo", "clothes": []},
     "gi": {"v_depth": 0.16, "v_width": 0.06}, "extra": {"frame_h": 1.8}},
    {"id": "mujer-2", "nombre": "Mujer 2",
     "phenotype": {"gender": 0.0, "age_years": 33, "race": {"african": 0.0, "asian": 1.0, "caucasian": 0.0}},
     "assets": {"skin": "middleage_asian_female.mhmat", "hair": "bob02.mhclo", "eyebrows": "eyebrow007.mhclo", "clothes": []},
     "gi": {"v_depth": 0.16, "v_width": 0.06}, "extra": {"frame_h": 1.8, "tint_hair": [0.16, 0.1, 0.07, 1]}},
]
NIVELES = [0.1, 0.3, 0.5, 0.7, 0.9]
GRIS = [0.4, 0.4, 0.4]  # cinturón neutro: el navegador lo tiñe conservando el sombreado

DEFAULTS = {"samples": 48, "size": [520, 800], "lens": 80, "style": "toon", "exposure": 0, "flat": 0.6,
            "flat_eyes": 0, "rim_strength": 0.25, "pose": "kamae", "camera": "full", "frame_h": 1.92,
            "belt_mask": True}


def spec(solo=None, niveles=None):
    renders = []
    idx = niveles if niveles is not None else range(5)
    for p in PERSONAJES:
        if solo and p["id"] != solo:
            continue
        for fi in idx:
            for mi in idx:
                gi = {"belt": GRIS, "stripe": GRIS}
                gi.update(p.get("gi", {}))
                renders.append({"name": f"{p['id']}__f{fi}_m{mi}", "fat": NIVELES[fi], "muscle": NIVELES[mi],
                                "phenotype": p["phenotype"], "assets": p["assets"], "gi": gi, **p.get("extra", {})})
    return {"defaults": DEFAULTS, "renders": renders}


def empaquetar(src, dst):
    from PIL import Image
    n = 0
    for f in sorted(os.listdir(src)):
        if not f.endswith(".png") or ".mask_" in f:
            continue
        name = f[:-4]
        pid, lvl = name.split("__")
        out = os.path.join(dst, pid); os.makedirs(out, exist_ok=True)
        Image.open(os.path.join(src, f)).convert("RGB").save(os.path.join(out, lvl + ".webp"), "WEBP", quality=84, method=6)
        belt = Image.open(os.path.join(src, f"{name}.mask_belt.png")).getchannel("A")
        stripe = Image.open(os.path.join(src, f"{name}.mask_stripe.png")).getchannel("A")
        Image.merge("RGB", (belt, stripe, Image.new("L", belt.size, 0))).save(os.path.join(out, lvl + ".mask.png"), optimize=True)
        n += 1
    meta = [{"id": p["id"], "nombre": p["nombre"], "defecto": bool(p.get("defecto"))} for p in PERSONAJES]
    json.dump(meta, open(os.path.join(dst, "personajes.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"{n} imágenes empaquetadas en {dst}")


if __name__ == "__main__":
    a = sys.argv[1:]
    if a and a[0] == "spec":
        solo = a[a.index("--solo") + 1] if "--solo" in a else None
        niv = [int(x) for x in a[a.index("--niveles") + 1].split(",")] if "--niveles" in a else None
        print(json.dumps(spec(solo, niv), ensure_ascii=False))
    elif a and a[0] == "empaquetar":
        empaquetar(a[1], a[2])
    else:
        print(__doc__)
