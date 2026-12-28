"""Çizimi anlama: gerçek birim, aynı paftadaki ayrı çizimler (kat planı / cephe / kesit), kapı ve pencere boşlukları.

Dosyadaki birim bilgisi ($INSUNITS) sık sık yanlıştır: metre çizilmiş bir planda "mm" yazabilir. Bu yüzden birim,
çizimin içindeki kanıtlarla seçilir: duvar kalınlığı, kapı kanadı yayının yarıçapı ve toplam boyut.
Yalnız standart kitaplık kullanılır.
"""
import math
from collections import Counter, defaultdict

UNITS = [("mm", 0.001), ("cm", 0.01), ("m", 1.0), ("inch", 0.0254), ("ft", 0.3048)]
WALL_T = (0.07, 0.50)      # gerçekçi duvar kalınlığı (m)
DOOR_R = (0.55, 1.35)      # kapı kanadı (m)


def _hist(vals):
    """Logaritmik kovalarda en yoğun değer."""
    c = Counter()
    for v, w in vals:
        if v > 0:
            c[round(math.log(v) * 12)] += w
    if not c:
        return None
    k = max(c, key=lambda q: c[q] + 0.5 * (c.get(q - 1, 0) + c.get(q + 1, 0)))
    return math.exp(k / 12)


def _pairs(segs, tmax):
    """Birbirine paralel ve bindirmeli en yakın çizgi çiftleri: (i, j, uzaklık, bindirme)."""
    groups = defaultdict(list)
    for i, (x1, y1, x2, y2) in enumerate(segs):
        L = math.hypot(x2 - x1, y2 - y1)
        if L <= 0:
            continue
        a = math.atan2(y2 - y1, x2 - x1) % math.pi
        k = round(a / math.radians(1)) % 180
        r = math.radians(k)
        ux, uy = math.cos(r), math.sin(r)
        s1, s2 = sorted((x1 * ux + y1 * uy, x2 * ux + y2 * uy))
        groups[k].append((-(x1 + x2) / 2 * uy + (y1 + y2) / 2 * ux, s1, s2, i))
    out = []
    for g in groups.values():
        g.sort()
        for a in range(len(g)):
            c, s1, s2, i = g[a]
            for b in range(a + 1, min(len(g), a + 60)):
                c2, q1, q2, j = g[b]
                d = c2 - c
                if d > tmax:
                    break
                ov = min(s2, q2) - max(s1, q1)
                if d > 1e-9 and ov > d * 0.8:
                    out.append((i, j, d, ov))
                    if ov > 0.95 * (s2 - s1):
                        break
    return out


def guess_unit(wall_segs, arcs, size, header, extra=()):
    """(ad, çarpan, kaynak). header: ($INSUNITS adı, çarpan) ya da None."""
    segs = wall_segs if len(wall_segs) <= 6000 else wall_segs[:: len(wall_segs) // 6000 + 1]
    t = _hist([(d, ov) for _, _, d, ov in _pairs(segs, size / 12)]) if segs else None
    # adı duvar demeyen katmanlardaki tipik çizgi aralığı (yedek kanıt)
    t2 = [v for v in (_hist([(d, ov) for _, _, d, ov in _pairs(e, size / 60)]) for e in extra if 40 <= len(e) <= 4000) if v]
    radii = sorted(a["r"] for a in arcs)
    r = radii
    r = _hist([(v, 1) for v in r]) if len(r) >= 2 else None
    best = None
    for name, f in UNITS:
        s = 0.0
        if t and WALL_T[0] <= t * f <= WALL_T[1]:
            s += 3 if 0.08 <= t * f <= 0.36 else 2
        elif any(0.08 <= v * f <= 0.36 for v in t2):
            s += 2
        if r and DOOR_R[0] <= r * f <= DOOR_R[1]:
            s += 3
        elif sum(DOOR_R[0] <= v * f <= 1.1 for v in radii) >= 3:
            s += 2
        if 4 <= size * f <= 400:
            s += 2
        elif 2 <= size * f <= 1500:
            s += 0.5
        if header and abs(header[1] - f) < 1e-12:
            s += 1.2
        if name in ("inch", "ft") and not (header and header[0] == name):
            s -= 3  # yalnız başlık da öyle diyorsa olası
        if best is None or s > best[0]:
            best = (s, name, f)
    _, name, f = best
    if header and abs(header[1] - f) < 1e-12:
        return name, f, "header"
    return name, f, ("fixed" if header else "guess")


def split_regions(layers, factor, gap=1.6):
    """Paftadaki birbirinden ayrı çizimleri bulur. layers: {ad: (tür, [(x1,y1,x2,y2)…])}.
    Dönüş: bölge numarası veren fonksiyon ve bölge kutuları."""
    pts = [s for kind, ss in layers.values() if kind != "hidden" for s in ss]
    if not pts:
        pts = [s for _, ss in layers.values() for s in ss]
    x0 = min(min(s[0], s[2]) for s in pts); x1 = max(max(s[0], s[2]) for s in pts)
    y0 = min(min(s[1], s[3]) for s in pts); y1 = max(max(s[1], s[3]) for s in pts)
    W, H = x1 - x0, y1 - y0
    big = max(W, H) * factor > 30
    cell = max(max(W, H) / 1400, 0.1 / factor)
    nx, ny = int(W / cell) + 1, int(H / cell) + 1
    occ = set()
    for kind, ss in layers.values():
        if kind == "hidden":
            continue
        for ax, ay, bx, by in ss:
            dx, dy = abs(bx - ax), abs(by - ay)
            # pafta çerçevesi / ayırıcı çizgiler: çizimleri birbirine bağlamasın
            if big and kind != "wall" and ((dy < 1e-6 * H and dx > 0.45 * W) or (dx < 1e-6 * W and dy > 0.45 * H)):
                continue
            n = max(1, int(max(dx, dy) / cell))
            for k in range(n + 1):
                occ.add((int((ax + (bx - ax) * k / n - x0) / cell), int((ay + (by - ay) * k / n - y0) / cell)))
    # kabalaştırarak birleştir: aralarında 'gap' metreden az boşluk olanlar aynı çizimdir
    q = max(1, int(round(gap / factor / cell / 2)))
    coarse = {(a // q, b // q) for a, b in occ}
    lab, n = {}, 0
    for c in coarse:
        if c in lab:
            continue
        stack = [c]
        lab[c] = n
        while stack:
            a, b = stack.pop()
            for da in (-1, 0, 1):
                for db in (-1, 0, 1):
                    d = (a + da, b + db)
                    if d in coarse and d not in lab:
                        lab[d] = n
                        stack.append(d)
        n += 1

    def region(x, y):
        return lab.get((int((x - x0) / cell) // q, int((y - y0) / cell) // q), -1)

    return region, n


def find_fills(wall_segs, factor):
    """Çift çizgili duvarların arası: dörtgenler (3B'de dolu duvar). [(x1,y1,x2,y2,kalınlık)] eksen çizgileri."""
    out = []
    for i, j, d, _ in _pairs(wall_segs, WALL_T[1] / factor):
        if d * factor < 0.05:
            continue
        a, b = wall_segs[i], wall_segs[j]
        L = math.hypot(a[2] - a[0], a[3] - a[1])
        ux, uy = (a[2] - a[0]) / L, (a[3] - a[1]) / L
        s = sorted(((b[0] - a[0]) * ux + (b[1] - a[1]) * uy, (b[2] - a[0]) * ux + (b[3] - a[1]) * uy))
        lo, hi = max(0, s[0]), min(L, s[1])
        if hi - lo <= 0:
            continue
        nx, ny = -uy, ux
        off = ((b[0] - a[0]) * nx + (b[1] - a[1]) * ny) / 2
        out.append((a[0] + ux * lo + nx * off, a[1] + uy * lo + ny * off, a[0] + ux * hi + nx * off, a[1] + uy * hi + ny * off, abs(off) * 2))
    return out


def find_openings(wall_segs, arcs, other_segs, factor, window_segs=()):
    """Duvardaki boşluklar. Karşılıklı duran iki duvar ucu (kısa kapama çizgisi) bir açıklıktır;
    yanında kapı yayı varsa kapı, içinden çizgi geçiyorsa pencere, yoksa açık geçiştir."""
    m = 1 / factor
    caps = []
    for x1, y1, x2, y2 in wall_segs:
        L = math.hypot(x2 - x1, y2 - y1)
        if WALL_T[0] * m <= L <= WALL_T[1] * m:
            caps.append(((x1 + x2) / 2, (y1 + y2) / 2, (x2 - x1) / L, (y2 - y1) / L, L))
    grid = defaultdict(list)
    G = 1.0 * m
    for k, s in enumerate(wall_segs):
        n = max(1, int(math.hypot(s[2] - s[0], s[3] - s[1]) / (G * 0.5)))
        for c in {(int((s[0] + (s[2] - s[0]) * q / n) // G), int((s[1] + (s[3] - s[1]) * q / n) // G)) for q in range(n + 1)}:
            grid[c].append(k)

    def crosses(ax, ay, bx, by):
        n = max(1, int(math.hypot(bx - ax, by - ay) / (G * 0.5)))
        ks = set()
        for q in range(n + 1):
            c = (int((ax + (bx - ax) * q / n) // G), int((ay + (by - ay) * q / n) // G))
            ks.update(grid.get(c, ()))
        for k in ks:
            cx, cy, dx, dy = wall_segs[k]
            den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx)
            if abs(den) < 1e-12:
                continue
            t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den
            u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den
            if 0.02 < t < 0.98 and -1e-6 <= u <= 1 + 1e-6:
                return True
        return False

    cand = []
    for i, (x, y, ux, uy, L) in enumerate(caps):
        for j in range(i + 1, len(caps)):
            X, Y, vx, vy, L2 = caps[j]
            d = math.hypot(X - x, Y - y)
            if not (0.55 * m <= d <= 4.2 * m) or abs(ux * vy - uy * vx) > 0.05 or abs(L - L2) > 0.12 * m:
                continue
            ex, ey = (X - x) / d, (Y - y) / d
            if abs(ex * ux + ey * uy) > 0.06 or abs((X - x) * ux + (Y - y) * uy) > 0.08 * m:
                continue
            cand.append((d, i, j))
    cand.sort()
    used, out = set(), []
    near = lambda a, x, y: math.hypot(a["x"] - x, a["y"] - y)
    arcs_left = [a for a in arcs if DOOR_R[0] * 0.8 * m <= a["r"] <= DOOR_R[1] * 1.1 * m]
    for d, i, j in cand:
        if i in used or j in used:
            continue
        x, y, _, _, L = caps[i]
        X, Y, _, _, L2 = caps[j]
        if crosses(x, y, X, Y):
            continue
        t = (L + L2) / 2
        door = [a for a in arcs_left if min(near(a, x, y), near(a, X, Y)) < t / 2 + 0.25 * m and a["r"] < d * 1.2]
        kind = "opening"
        hinge = None
        if door and d <= 1.35 * sum(q["r"] for q in door[:2]):
            kind = "door"
            a = door[0]
            hinge = [a["x"], a["y"], (a["p"][0] + a["q"][0]) / 2, (a["p"][1] + a["q"][1]) / 2, len(door)]
            arcs_left = [q for q in arcs_left if q not in door]
        else:
            ex, ey = (X - x) / d, (Y - y) / d
            hit = 0
            for sx, sy, tx, ty in window_segs or other_segs:
                sl = math.hypot(tx - sx, ty - sy)
                if sl < 0.5 * d or sl > 1.6 * d:
                    continue
                if abs((tx - sx) * ey - (ty - sy) * ex) / sl > 0.05:
                    continue
                mx, my = (sx + tx) / 2 - (x + X) / 2, (sy + ty) / 2 - (y + Y) / 2
                if abs(mx * ex + my * ey) < 0.3 * d and abs(my * ex - mx * ey) < t:
                    hit += 1
                    if hit >= 2:
                        break
            if hit >= 1:
                kind = "window"
        used.update((i, j))
        out.append({"kind": kind, "x1": x, "y1": y, "x2": X, "y2": Y, "t": t, "hinge": hinge})
    out += _cap_to_face(caps, used, wall_segs, crosses, arcs_left, window_segs or other_segs, out, m)
    # Duvar uçları kapatılmamış çizimlerde kapılar yaydan bulunur. Kapanış doğrultusu bir duvara paralel ve onun
    # hizasında olmalıdır; koltuk, lavabo gibi eşya yayları böyle elenir.
    axes = find_fills(wall_segs, factor) or [(*w, 0.12 * m) for w in wall_segs]
    for a in arcs_left:
        best = None
        for e in (a["p"], a["q"]):
            d = math.hypot(e[0] - a["x"], e[1] - a["y"]) or 1e-9
            ux, uy = (e[0] - a["x"]) / d, (e[1] - a["y"]) / d
            for x1, y1, x2, y2, t in axes:
                L = math.hypot(x2 - x1, y2 - y1) or 1e-9
                vx, vy = (x2 - x1) / L, (y2 - y1) / L
                if abs(ux * vy - uy * vx) > 0.22:
                    continue
                o1 = (a["x"] - x1) * vy - (a["y"] - y1) * vx
                o2 = (e[0] - x1) * vy - (e[1] - y1) * vx
                if max(abs(o1), abs(o2)) > t / 2 + 0.2 * m:
                    continue
                s1 = (a["x"] - x1) * vx + (a["y"] - y1) * vy
                s2 = (e[0] - x1) * vx + (e[1] - y1) * vy
                lo, hi = min(s1, s2), max(s1, s2)
                gap = max(0, -hi, lo - L)
                over = min(L, hi) - max(0, lo)
                if gap > 0.35 * m or over > 0.35 * d:
                    continue
                sc = gap + abs(o1) + abs(o2) + max(0, over)
                if best is None or sc < best[0]:
                    best = (sc, x1 + vx * s1, y1 + vy * s1, x1 + vx * s2, y1 + vy * s2, t)
        if not best:
            continue
        _, x1, y1, x2, y2, t = best
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2
        if any(math.hypot((o["x1"] + o["x2"]) / 2 - mx, (o["y1"] + o["y2"]) / 2 - my) < max(0.45 * m, math.hypot(o["x1"] - o["x2"], o["y1"] - o["y2"]) / 2) for o in out):
            continue
        out.append({"kind": "door", "x1": x1, "y1": y1, "x2": x2, "y2": y2, "t": t,
                    "hinge": [x1, y1, (a["p"][0] + a["q"][0]) / 2, (a["p"][1] + a["q"][1]) / 2, 1]})
    return out


def _cap_to_face(caps, used, wall_segs, crosses, arcs, win, out, m):
    """Bir ucu duvar bitişi, öbür ucu dik duvarın yüzü olan açıklıklar (köşeye dayanan kapı / pencere)."""
    res = []
    for i, (x, y, ux, uy, L) in enumerate(caps):
        if i in used:
            continue
        for sx, sy in ((-uy, ux), (uy, -ux)):
            hit = None
            for cx, cy, dx, dy in wall_segs:
                ex, ey = dx - cx, dy - cy
                den = sx * ey - sy * ex
                ln = math.hypot(ex, ey)
                if ln < 0.3 * m or abs(den) < 0.97 * ln:  # yalnız ışına dik yüzler
                    continue
                t = ((cx - x) * ey - (cy - y) * ex) / den
                u = ((cx - x) * sy - (cy - y) * sx) / den
                if t > 0.05 * m and -0.02 <= u <= 1.02 and (hit is None or t < hit):
                    hit = t
            if hit is None or not (0.55 * m <= hit <= 2.6 * m):
                continue
            X, Y = x + sx * hit, y + sy * hit
            if crosses(x, y, X, Y):
                continue
            mx, my = (x + X) / 2, (y + Y) / 2
            if any(math.hypot((o["x1"] + o["x2"]) / 2 - mx, (o["y1"] + o["y2"]) / 2 - my) < 0.5 * m for o in out + res):
                continue
            near = [a for a in arcs if min(math.hypot(a["x"] - x, a["y"] - y), math.hypot(a["x"] - X, a["y"] - Y)) < L / 2 + 0.25 * m and hit / 1.35 <= a["r"] < hit * 1.2]
            kind = None
            hinge = None
            if near:
                kind, a = "door", near[0]
                hinge = [a["x"], a["y"], (a["p"][0] + a["q"][0]) / 2, (a["p"][1] + a["q"][1]) / 2, len(near)]
            else:
                for ax, ay, bx, by in win:
                    sl = math.hypot(bx - ax, by - ay)
                    if 0.5 * hit <= sl <= 1.6 * hit and abs((bx - ax) * sy - (by - ay) * sx) / sl < 0.05:
                        qx, qy = (ax + bx) / 2 - mx, (ay + by) / 2 - my
                        if abs(qx * sx + qy * sy) < 0.3 * hit and abs(qy * sx - qx * sy) < L:
                            kind = "window"
                            break
            if kind:
                for a in near:
                    if a in arcs:
                        arcs.remove(a)
                res.append({"kind": kind, "x1": x, "y1": y, "x2": X, "y2": Y, "t": L, "hinge": hinge})
                used.add(i)
                break
    return res


def wall_like(segs, factor):
    """Bir katmanda duvar gibi görünen (7–50 cm aralıklı paralel) çizgilerin toplam uzunluğu, m."""
    if not segs or len(segs) > 8000:
        return 0.0
    return sum(ov for _, _, d, ov in _pairs(segs, WALL_T[1] / factor) if d * factor >= WALL_T[0] and ov * factor > 0.6) * factor
