"""Ölçüm cihazlarından gelen veriyi metreye çeviren saf fonksiyonlar (donanımsız test edilebilir).

Desteklenen yollar:
  * Bilinen profiller: Leica DISTO (BLE, float32 metre), Bosch GLM/PLR (BLE, C0 55 10 ... çerçevesi).
  * Metin (ASCII) gönderen cihazlar: "1.234 m", "123.4cm", "4' 5 1/2\"" gibi.
  * Öğrenme modu: protokolü bilinmeyen cihazda kullanıcı ekrandaki değeri girer; son paketlerde bu
    değeri veren çözümleyici (karakteristik, ofset, veri tipi, ölçek) aranır ve cihaz adına kaydedilir.
"""
import re
import struct

LEICA_SERVICE = "3ab10100-f831-4395-b29d-570977d5bf94"
LEICA_DISTANCE = "3ab10101-f831-4395-b29d-570977d5bf94"
BOSCH_SERVICE = "02a6c0d0-0451-4000-b000-fb3210111989"
BOSCH_CHAR = "02a6c0d1-0451-4000-b000-fb3210111989"
BOSCH_ENABLE = bytes([0xC0, 0x55, 0x02, 0x01, 0x00, 0x1A])  # her ölçümü otomatik gönder

PROFILES = {
    "leica": {"name": "Leica DISTO", "service": LEICA_SERVICE, "keywords": ("disto", "leica")},
    "bosch": {"name": "Bosch GLM / PLR", "service": BOSCH_SERVICE, "keywords": ("glm", "plr", "bosch", "zamo")},
    "generic": {"name": "Genel (metin / öğrenme)", "service": None, "keywords": ()},
}

UNIT_M = {"mm": 0.001, "cm": 0.01, "m": 1.0, "in": 0.0254, '"': 0.0254, "inch": 0.0254, "ft": 0.3048, "'": 0.3048}
MIN_M, MAX_M = 0.005, 500.0


def guess_profile(name: str, service_uuids=()) -> str:
    low = (name or "").lower()
    uu = {str(u).lower() for u in service_uuids or ()}
    for pid, p in PROFILES.items():
        if p["service"] and p["service"] in uu:
            return pid
    for pid, p in PROFILES.items():
        if any(k in low for k in p["keywords"]):
            return pid
    return "generic"


def _ok(v):
    return v is not None and MIN_M <= v <= MAX_M


def parse_text(text: str, default_unit: str = "m"):
    """Metin ölçüyü metreye çevirir; anlaşılamazsa None."""
    if text is None:
        return None
    s = str(text).strip().replace("’", "'").replace("”", '"').replace("″", '"').replace("′", "'")
    s = s.strip("\x00\r\n\t ;")
    if not s:
        return None
    if "," in s and "." in s:  # "1.234,56" / "1,234.56": sondaki ondalık ayracıdır
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".")
    # ft-in: 11' 4 1/2"  |  11'4"  |  11'
    m = re.fullmatch(r"(\d+(?:\.\d+)?)\s*'\s*(?:(\d+(?:\.\d+)?)?(?:\s*(\d+)\s*/\s*(\d+))?\s*\"?)?", s)
    if m and ("'" in s):
        ft = float(m.group(1))
        inch = float(m.group(2) or 0)
        if m.group(3):
            if float(m.group(4)) == 0:
                return None
            inch += float(m.group(3)) / float(m.group(4))
        v = ft * 0.3048 + inch * 0.0254
        return v if _ok(v) else None
    # inç (kesirli): 59 9/16"  |  59.5 in
    m = re.fullmatch(r"(\d+(?:\.\d+)?)?(?:\s*(\d+)\s*/\s*(\d+))?\s*(\"|in|inch)", s, re.I)
    if m and (m.group(1) or m.group(2)):
        if m.group(2) and float(m.group(3)) == 0:
            return None
        inch = float(m.group(1) or 0) + (float(m.group(2)) / float(m.group(3)) if m.group(2) else 0)
        v = inch * 0.0254
        return v if _ok(v) else None
    # sayı + birim
    m = re.search(r"(-?\d+(?:\.\d+)?)\s*(mm|cm|m|ft|in|inch)?\b", s, re.I)
    if not m:
        return None
    unit = (m.group(2) or default_unit or "m").lower()
    v = float(m.group(1)) * UNIT_M.get(unit, 1.0)
    return v if _ok(v) else None


def decode_profile(profile: str, char_uuid: str, data: bytes):
    """Bilinen profile göre paket çözümü."""
    cu = str(char_uuid).lower()
    if profile == "leica" and cu == LEICA_DISTANCE and len(data) >= 4:
        v = struct.unpack_from("<f", data, 0)[0]
        return v if _ok(v) else None
    if profile == "bosch" and len(data) >= 11 and data[0] == 0xC0 and data[1] == 0x55 and data[2] == 0x10:
        v = struct.unpack_from("<f", data, 7)[0]
        return v if _ok(v) else None
    return None


def decode_ascii(data: bytes, default_unit="m"):
    try:
        txt = bytes(data).decode("ascii")
    except UnicodeDecodeError:
        return None
    if not re.search(r"\d", txt) or any(ord(c) < 9 for c in txt.rstrip("\x00")):
        return None
    return parse_text(txt, default_unit)


TYPES = {
    "f32le": ("<f", 4), "f32be": (">f", 4),
    "u16le": ("<H", 2), "u16be": (">H", 2), "u32le": ("<I", 4), "u32be": (">I", 4), "i32le": ("<i", 4),
}
SCALES = (1.0, 0.001, 0.0001, 0.01, 0.00005, 0.0254, 0.3048, 0.1)


def decode_with(decoder: dict, char_uuid: str, data: bytes):
    if decoder.get("char") and decoder["char"] != str(char_uuid).lower():
        return None
    if decoder.get("type") == "ascii":
        return decode_ascii(data)
    fmt, size = TYPES[decoder["type"]]
    off = decoder["offset"]
    if len(data) < off + size:
        return None
    if "prefix" in decoder and data[: len(decoder["prefix"]) // 2].hex() != decoder["prefix"]:
        return None
    v = struct.unpack_from(fmt, data, off)[0] * decoder["scale"]
    return v if _ok(v) else None


LEARN_SAMPLES = 3      # kaydetmeden önce aynı formatı doğrulayan ölçüm sayısı
LEARN_WINDOW = 5       # her ölçümde bakılan en yeni paket sayısı


def _tol(value_m):
    return max(0.002, value_m * 0.001)


def candidates(packets, value_m: float):
    """Bu ölçümü açıklayabilen bütün çözümleyiciler: {(karakteristik, tip, ofset, ölçek): ilk iki bayt}."""
    out, tol = {}, _tol(value_m)
    for char, data in packets[-LEARN_WINDOW:]:
        char, head = str(char).lower(), bytes(data[:2]).hex()
        a = decode_ascii(data)
        if a is not None and abs(a - value_m) <= tol:
            out.setdefault((char, "ascii", 0, 1.0), set()).add(head)
        for tname, (fmt, size) in TYPES.items():
            for off in range(0, len(data) - size + 1):
                raw = struct.unpack_from(fmt, data, off)[0]
                for sc in SCALES:
                    v = raw * sc
                    if v == v and abs(v - value_m) <= tol:
                        out.setdefault((char, tname, off, sc), set()).add(head)
    return out


class Learner:
    """Öğrenme oturumu. Tek ölçümde rastgele baytlar da tesadüfen uyabilir; bu yüzden aynı çözümleyici
    birbirinden farklı LEARN_SAMPLES ölçümün hepsini açıklamadan kaydedilmez."""

    def __init__(self):
        self.reset()

    def reset(self):
        self.values, self.cands = [], None

    def add(self, packets, value_m: float):
        n = len(self.values)
        if not packets:
            return {"error": "Yeni veri gelmedi. Cihazda bir ölçüm yapıp ekrandaki değeri tekrar girin."}
        if any(abs(value_m - v) < 0.05 for v in self.values):
            return {"error": "Bu ölçü öncekine çok yakın. En az 5 cm farklı bir mesafe ölçün."}
        new = candidates(packets, value_m)
        if not new:
            return {"error": "Son paketlerde bu değer bulunamadı. Cihazda yeni bir ölçüm yapıp ekrandaki değeri tekrar girin."}
        if self.cands is None:
            merged = new
        else:
            merged = {k: self.cands[k] | new[k] for k in self.cands.keys() & new.keys()}
            if not merged:
                self.reset()
                return {"error": "Ölçümler aynı formatla açıklanamadı, öğrenme sıfırlandı. Baştan başlayın ya da klavye modunu kullanın."}
        self.values.append(value_m)
        self.cands = merged
        if n + 1 < LEARN_SAMPLES:
            return {"ok": True, "done": False, "step": n + 1}

        def rank(k):
            _, t, off, _ = k
            return (t != "ascii", not t.startswith("f32"), off, -TYPES.get(t, ("", 0))[1])  # eşitse geniş tip: uzun mesafelerde taşmasın

        key = min(merged, key=rank)
        char, t, off, sc = key
        if t == "ascii":
            dec = {"char": char, "type": "ascii", "v": 2}
        else:
            dec = {"char": char, "type": t, "offset": off, "scale": sc, "v": 2}
            if off >= 2 and len(merged[key]) == 1:
                dec["prefix"] = next(iter(merged[key]))
        self.reset()
        return {"ok": True, "done": True, "decoder": dec}
