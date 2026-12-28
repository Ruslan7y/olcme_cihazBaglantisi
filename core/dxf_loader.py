"""AutoCAD planını (DXF / DWG) okuyup katman katman 2B çizgi parçalarına çevirir.

Çıktı arayüze JSON olarak gider; 3B model, kamera ve görüş hesapları arayüzde yapılır.
Koordinatlar çizim biriminde döner, birim çarpanı (metreye) ayrıca verilir; kullanıcı
arayüzden birimi değiştirebilir.
"""
import math
import re
from pathlib import Path

import ezdxf
from ezdxf import colors
from ezdxf import path as ezpath

from . import converter
from . import plan_analyze as pa

# $INSUNITS kodu -> (ad, metre çarpanı)
INSUNITS = {
    1: ("inch", 0.0254),
    2: ("ft", 0.3048),
    4: ("mm", 0.001),
    5: ("cm", 0.01),
    6: ("m", 1.0),
}

# Bu katman adları duvar olarak önerilir. PARTS adın içinde geçebilir ("ICDUVAR"); WORDS tam kelime olmalıdır
# ("RAF" evet, "FOTOGRAF" ve "GRAFIK" hayır).
WALL_PARTS = ("duvar", "divar", "wall", "perde", "kolon", "column", "beton", "tugla", "стен", "колонн")
WALL_WORDS = re.compile(r"raf(lar.*|i)?|racks?|racking|shelf|shelves|shelving|regale?")  # raflar da görüşü keser
# Bu katmanlar varsayılan olarak gizlenir
HIDE_PARTS = ("tree", "agac", "bitki", "text", "yazi", "olcu", "tarama", "hatch", "defpoints", "pafta")
HIDE_WORDS = re.compile(r"dims?|dimensions?|aks(lar.*)?|axis|axes")

SKIP_TYPES = {
    "TEXT", "MTEXT", "DIMENSION", "ARC_DIMENSION", "LARGE_RADIAL_DIMENSION", "ATTRIB", "ATTDEF",
    "HATCH", "MPOLYGON", "POINT", "SOLID", "TRACE", "3DFACE", "IMAGE", "WIPEOUT", "LEADER", "MLEADER",
    "MULTILEADER", "VIEWPORT", "MESH", "REGION", "3DSOLID", "BODY", "SURFACE", "XLINE", "RAY",
    "OLE2FRAME", "TOLERANCE", "ACAD_TABLE", "SHAPE", "UNDERLAY", "PDFUNDERLAY", "DWFUNDERLAY",
    "DGNUNDERLAY",
}

MAX_SEGMENTS = 400_000

class PlanError(Exception):
    pass


def _walk(entities, parent_layer=None, depth=0):
    """Blok referanslarını (INSERT) açarak tüm çizim nesnelerini (katman, nesne) olarak üretir.
    Blok içinde '0' katmanındaki nesneler bloğun yerleştirildiği katmanı alır (AutoCAD kuralı)."""
    for e in entities:
        t = e.dxftype()
        layer = e.dxf.get("layer", "0") or "0"
        if layer == "0" and parent_layer:
            layer = parent_layer
        if t == "INSERT":
            if depth > 8:
                continue
            try:
                yield from _walk(e.virtual_entities(), layer, depth + 1)
            except Exception:  # bozuk / desteklenmeyen ölçekli bloklar atlanır
                continue
        elif t in SKIP_TYPES:
            continue
        else:
            yield layer, e


def _layer_color(doc, name):
    try:
        layer = doc.layers.get(name)
        if layer.rgb is not None:
            r, g, b = layer.rgb
        else:
            r, g, b = colors.aci2rgb(abs(layer.color) or 7)
        return f"#{r:02x}{g:02x}{b:02x}"
    except Exception:
        return "#888888"


def _layer_hidden(doc, name):
    try:
        layer = doc.layers.get(name)
        return layer.is_off() or layer.is_frozen()
    except Exception:
        return False


def _tokens(name):
    """Katman adını kelimelere böler: 'A-WallFull_01' -> ['a', 'wall', 'full']. Türkçe harfler sadeleştirilir."""
    s = re.sub(r"(?<=[a-zçğıöşü])(?=[A-ZÇĞİÖŞÜ])", " ", name)
    s = s.replace("İ", "i").replace("I", "i").lower().translate(str.maketrans("çğıöşü", "cgiosu"))
    return [t for t in re.split(r"[^a-z\u0400-\u04ff]+", s) if t]


def _suggest(name, hidden_in_cad):
    if hidden_in_cad:
        return "hidden"
    tokens = _tokens(name)
    joined = " ".join(tokens)
    # Önce ölçü / yazı / tarama: "DUVAR_OLCU" duvar değildir
    if any(k in joined for k in HIDE_PARTS) or any(HIDE_WORDS.fullmatch(t) for t in tokens):
        return "hidden"
    if any(k in joined for k in WALL_PARTS) or any(WALL_WORDS.fullmatch(t) for t in tokens):
        return "wall"
    return "line"


def read_document(file_path, oda_path=None):
    p = Path(file_path)
    if not p.is_file():
        raise PlanError(f"Dosya bulunamadı: {p}")
    ext = p.suffix.lower()
    try:
        if ext == ".dxf":
            try:
                return ezdxf.readfile(str(p))
            except Exception:  # noqa: BLE001 - bozuk dosyada onarma denenir
                from ezdxf import recover

                doc, _auditor = recover.readfile(str(p))
                return doc
        if ext == ".dwg":
            if not oda_path:
                raise PlanError("ODA_MISSING")
            return converter.read_dwg(str(p), oda_path)
    except PlanError:
        raise
    except converter.ConvertError as exc:
        raise PlanError(str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise PlanError(f"Dosya okunamadı: {exc}") from exc
    raise PlanError("Sadece .dwg ve .dxf dosyaları desteklenir.")


OBJ_WORDS = ("furniture", "tefris", "mobilya", "mebel", "door", "kapi", "window", "pencere", "cam", "tree", "agac", "bitki", "plant",
             "hatch", "tarama", "seramik", "detay", "gorunus", "cephe", "aks", "olcu", "yazi", "text", "merdiven", "stair")
WIN_WORDS = ("window", "pencere", "cam", "glass", "okno", "dograma")
ROOM_WORDS = re.compile(r"salon|oturma|mutfak|yatak|banyo|wc|tuvalet|hol|koridor|antre|giris|oda|depo|ofis|kiler|balkon|teras|garaj|dus|lavabo|"
                        r"kitchen|bed|bath|living|hall|toilet|garage|office|otaq|metbex|vanna|кух|спальн|ванн|туалет|гостин|корид", re.I)


def _plain(name):
    return " ".join(_tokens(name))


def _texts(msp):
    """Oda adı olabilecek yazılar (TEXT / MTEXT)."""
    out = []
    for e in msp.query("TEXT MTEXT"):
        try:
            t = (e.plain_text() if e.dxftype() == "MTEXT" else e.dxf.text).replace("\n", " ").strip()
            if 1 < len(t) < 40 and ROOM_WORDS.search(_plain(t) or t):
                p = e.dxf.insert
                out.append((float(p.x), float(p.y), re.sub(r"\s+", " ", t)))
        except Exception:  # noqa: BLE001
            continue
    return out


def _collect(doc):
    """Katman -> çizgi parçaları, kapalı şekiller ve kapı yayları (çizim biriminde)."""
    raw, arcs = {}, []
    for layer, e in _walk(doc.modelspace()):
        try:
            if e.dxftype() == "ARC":
                sweep = (e.dxf.end_angle - e.dxf.start_angle) % 360
                if 25 <= sweep <= 110:
                    c, p, q = e.ocs().to_wcs(e.dxf.center), e.start_point, e.end_point
                    arcs.append({"x": c.x, "y": c.y, "r": abs(e.dxf.radius), "p": (p.x, p.y), "q": (q.x, q.y), "layer": layer})
            elif e.dxftype() == "ELLIPSE" and e.dxf.ratio > 0.85:  # ölçekli bloktaki kapı yayı
                sweep = math.degrees((e.dxf.end_param - e.dxf.start_param) % math.tau)
                if 25 <= sweep <= 110:
                    c, p, q = e.dxf.center, e.start_point, e.end_point
                    arcs.append({"x": c.x, "y": c.y, "r": e.dxf.major_axis.magnitude, "p": (p.x, p.y), "q": (q.x, q.y), "layer": layer})
            elif e.dxftype() == "LWPOLYLINE" and e.has_arc and len(e) <= 6:
                for v in e.virtual_entities():
                    if v.dxftype() == "ARC" and 60 <= (v.dxf.end_angle - v.dxf.start_angle) % 360 <= 110:
                        c, p, q = v.ocs().to_wcs(v.dxf.center), v.start_point, v.end_point
                        arcs.append({"x": c.x, "y": c.y, "r": abs(v.dxf.radius), "p": (p.x, p.y), "q": (q.x, q.y), "layer": layer})
            pth = ezpath.make_path(e)
        except Exception:  # noqa: BLE001 - desteklenmeyen / bozuk nesne atlanır
            continue
        if len(pth) == 0 and not pth.has_sub_paths:
            continue
        raw.setdefault(layer, []).append(pth)
    return raw, arcs


def load(file_path, oda_path=None) -> dict:
    """Paftadaki en uygun kat planını döndürür. Birden çok çizim varsa hepsi 'plans' listesindedir (en olası plan önce)."""
    doc = read_document(file_path, oda_path)
    paths, arcs = _collect(doc)
    if not paths:
        raise PlanError("Planda okunabilir çizgi bulunamadı (model alanı boş olabilir).")
    hidden = {n: _layer_hidden(doc, n) for n in paths}
    kinds = {n: _suggest(n, hidden[n]) for n in paths}
    vis = [p for n, ps in paths.items() if kinds[n] != "hidden" for p in ps] or [p for ps in paths.values() for p in ps]
    box = ezpath.bbox(vis, fast=True)
    size = max(box.extmax.x - box.extmin.x, box.extmax.y - box.extmin.y) or 1.0

    def flatten(dist):
        segs, solids, total = {}, {}, 0
        for name, ps in paths.items():
            out = []
            for pth in ps:
                for sp in (pth.sub_paths() if pth.has_sub_paths else [pth]):
                    try:
                        pts = list(sp.flattening(dist, segments=4))
                    except Exception:  # noqa: BLE001
                        continue
                    if len(pts) >= 4 and pts[0].isclose(pts[-1], abs_tol=dist * 2):
                        solids.setdefault(name, []).append([(q.x, q.y) for q in pts[:-1]])
                    for a, b in zip(pts, pts[1:]):
                        if (b.x - a.x) ** 2 + (b.y - a.y) ** 2 > 1e-18:
                            out.append((a.x, a.y, b.x, b.y))
            if out:
                segs[name] = out
                total += len(out)
                if total > MAX_SEGMENTS:
                    raise PlanError("Plan çok büyük (400.000'den fazla çizgi). AutoCAD'de sadece ilgili katı "
                                    "ayrı bir dosyaya kaydedip tekrar deneyin.")
        return segs, solids

    # 1) Birim: önce kaba düzleştirmeyle kanıt toplanır, sonra gerçek 1 cm hassasiyetle yeniden düzleştirilir
    rough, _ = flatten(size / 2000)
    wall_rough = [s for n, ss in rough.items() if kinds[n] == "wall" for s in ss]
    if len(wall_rough) < 8:
        cand = [n for n in rough if kinds[n] == "line" and not any(w in _plain(n) for w in OBJ_WORDS)]
        wall_rough = [s for n in cand for s in rough[n]]
    code = int(doc.header.get("$INSUNITS", 0) or 0)
    unit, factor, source = pa.guess_unit(wall_rough, [a for a in arcs if a["r"] > size / 1500], size, INSUNITS.get(code),
                                         [ss for n, ss in rough.items() if kinds[n] == "line" and not any(w in _plain(n) for w in OBJ_WORDS)])
    segs, solids = flatten(max(0.01 / factor, 1e-7))

    # 2) Aynı paftadaki ayrı çizimler
    region, _n = pa.split_regions({n: (kinds[n], ss) for n, ss in segs.items()}, factor)
    by = {}
    for name, ss in segs.items():
        for s in ss:
            r = region((s[0] + s[2]) / 2, (s[1] + s[3]) / 2)
            if r >= 0:
                by.setdefault(r, {}).setdefault(name, []).append(s)
    texts = _texts(doc.modelspace())
    plans = []
    for r, ls in by.items():
        p = _region_plan(doc, Path(file_path).name, r, region, ls, solids, arcs, texts, kinds, hidden, (unit, factor, source, code))
        if p:
            plans.append(p)
    if not plans:
        raise PlanError("Planda okunabilir çizgi bulunamadı (model alanı boş olabilir).")
    plans.sort(key=lambda p: -p["score"])
    # cephe ve kesitler: kapı yayı olan bir plan varken yaysız çizimler kat planı sayılmaz
    top = plans[0]["score"]
    for p in plans:
        p["isPlan"] = p is plans[0] or (p["doors"] >= 2 and p["score"] > 0.2 * top)
    best = dict(plans[0])
    if len(plans) > 1:
        best["plans"] = plans[:12]
    return best


def _region_plan(doc, fname, r, region, ls, solids, arcs, texts, kinds, hidden, unit4):
    unit, factor, source, code = unit4
    shown = [s for n, ss in ls.items() if kinds[n] != "hidden" for s in ss]
    if len(shown) < 4:
        return None
    minx = min(min(s[0], s[2]) for s in shown); maxx = max(max(s[0], s[2]) for s in shown)
    miny = min(min(s[1], s[3]) for s in shown); maxy = max(max(s[1], s[3]) for s in shown)
    if min(maxx - minx, maxy - miny) * factor < 1.5:
        return None
    kd = {n: kinds[n] for n in ls}
    # Bu çizimde duvar katmanı yoksa ya da çok azsa: duvar gibi çift çizgili katman aranır
    likes = {n: pa.wall_like(ss, factor) for n, ss in ls.items() if kd[n] != "hidden"}
    named = sum(likes.get(n, 0) for n in kd if kd[n] == "wall")
    if named < 0.35 * (maxx - minx + maxy - miny) * factor:
        cand = {n: v for n, v in likes.items() if kd[n] == "line" and not any(w in _plain(n) for w in OBJ_WORDS)}
        if cand:
            n = max(cand, key=cand.get)
            if cand[n] > max(4.0, named):
                kd[n] = "wall"
    if not any(v == "wall" for v in kd.values()):
        for n in sorted(ls, key=lambda q: -sum(math.hypot(s[2] - s[0], s[3] - s[1]) for s in ls[q])):
            if kd[n] == "line":
                kd[n] = "wall"
                break
    walls = [s for n, ss in ls.items() if kd[n] == "wall" for s in ss]
    others = [s for n, ss in ls.items() if kd[n] == "line" for s in ss]
    wins = [s for n, ss in ls.items() if any(w in _plain(n) for w in WIN_WORDS) for s in ss]
    ra = [a for a in arcs if region((a["p"][0] + a["q"][0]) / 2, (a["p"][1] + a["q"][1]) / 2) == r]
    ops = pa.find_openings(walls, ra, others, factor, wins)
    fills = pa.find_fills(walls, factor)
    q = lambda v: round(v, 5)
    X, Y = (lambda x: q(x - minx)), (lambda y: q(y - miny))
    layers = []
    for n, ss in ls.items():
        layers.append({"name": n, "color": _layer_color(doc, n), "count": len(ss),
                       "length": round(sum(math.hypot(s[2] - s[0], s[3] - s[1]) for s in ss), 3), "suggested": kd[n]})
    layers.sort(key=lambda l: (l["suggested"] != "wall", -l["length"]))
    sol = {}
    for n, polys in solids.items():
        keep = [[c for (a, b) in p for c in (X(a), Y(b))] for p in polys if region(p[0][0], p[0][1]) == r]
        if keep:
            sol[n] = keep
    doors = sum(o["kind"] == "door" for o in ops)
    wlen = sum(math.hypot(s[2] - s[0], s[3] - s[1]) for s in walls) * factor
    return {
        "file": fname, "units": {"name": unit, "factor": factor, "source": source, "code": code},
        "size": [q(maxx - minx), q(maxy - miny)], "layers": layers,
        "segments": {n: [c for s in ss for c in (X(s[0]), Y(s[1]), X(s[2]), Y(s[3]))] for n, ss in ls.items()},
        "solids": sol, "total": sum(len(ss) for ss in ls.values()),
        "openings": [{**o, "x1": X(o["x1"]), "y1": Y(o["y1"]), "x2": X(o["x2"]), "y2": Y(o["y2"]), "t": q(o["t"]),
                      "hinge": o["hinge"] and [X(o["hinge"][0]), Y(o["hinge"][1]), X(o["hinge"][2]), Y(o["hinge"][3]), o["hinge"][4]]} for o in ops],
        "fills": [[X(f[0]), Y(f[1]), X(f[2]), Y(f[3]), q(f[4])] for f in fills],
        "texts": [[X(x), Y(y), t] for x, y, t in texts if minx <= x <= maxx and miny <= y <= maxy],
        "doors": doors, "score": round(doors * 12 + min(wlen, 200) * 0.2 + min(len(ra), 10), 2),
    }
