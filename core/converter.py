"""DWG -> DXF dönüştürücü katmanı.

DWG kapalı bir formattır; Python doğrudan okuyamaz. Bu yüzden kullanıcının
bilgisayarında kurulu olan ücretsiz ODA File Converter arka planda, pencere
açmadan komut satırıyla çağrılır. Dönüştürücü bulunamazsa program bunu
kullanıcıya bildirir ve yolunu seçtirir; DXF dosyaları dönüştürücü olmadan açılır.

Sağlamlık için:
- DWG, Türkçe karakter ve boşluk içermeyen geçici bir klasöre "plan.dwg" adıyla
  kopyalanır (ODA bazı sürümlerde Unicode yollarda sessizce başarısız olur).
- Dosyanın gerçekten DWG olup olmadığı ve sürümü başlıktan okunur.
- Çıktı oluşmazsa ODA'nın .err dosyası okunup kullanıcıya anlaşılır mesaj verilir.
"""
import glob
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import ezdxf

ODA_DOWNLOAD_URL = "https://www.opendesign.com/guestfiles/oda_file_converter"
EXE_NAME = "ODAFileConverter.exe" if sys.platform == "win32" else "ODAFileConverter"

DWG_VERSIONS = {
    "AC1032": "AutoCAD 2018–2025", "AC1027": "AutoCAD 2013–2017", "AC1024": "AutoCAD 2010–2012",
    "AC1021": "AutoCAD 2007–2009", "AC1018": "AutoCAD 2004–2006", "AC1015": "AutoCAD 2000–2002",
    "AC1014": "AutoCAD R14", "AC1012": "AutoCAD R13",
}


class ConvertError(Exception):
    pass


def _registry_locations():
    """Windows kayıt defterindeki kaldırma kayıtlarından kurulum klasörünü bulur."""
    if sys.platform != "win32":
        return []
    try:
        import winreg
    except ImportError:
        return []
    found = []
    roots = [
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ]
    for hive, key in roots:
        try:
            with winreg.OpenKey(hive, key) as k:
                for i in range(winreg.QueryInfoKey(k)[0]):
                    try:
                        with winreg.OpenKey(k, winreg.EnumKey(k, i)) as sub:
                            name = str(winreg.QueryValueEx(sub, "DisplayName")[0])
                            if "oda" not in name.lower() or "convert" not in name.lower():
                                continue
                            for val in ("InstallLocation", "DisplayIcon"):
                                try:
                                    v = str(winreg.QueryValueEx(sub, val)[0]).strip('"').split(",")[0]
                                except OSError:
                                    continue
                                p = Path(v)
                                found.append(str(p if p.suffix.lower() == ".exe" else p / EXE_NAME))
                    except OSError:
                        continue
        except OSError:
            continue
    return found


def _candidates():
    """Olası kurulum yerleri. Yeni ODA sürümleri klasör adına sürüm ekler:
    C:\\Program Files\\ODA\\ODAFileConverter 27.1.0\\ODAFileConverter.exe"""
    if sys.platform == "win32":
        bases = {
            os.environ.get("ProgramFiles", r"C:\Program Files"),
            os.environ.get("ProgramW6432", r"C:\Program Files"),
            os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
            os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs"),
            r"C:\Program Files", r"D:\Program Files",
        }
        found = []
        for base in bases:
            if not base:
                continue
            found += glob.glob(os.path.join(base, "ODA", "ODAFileConverter*", EXE_NAME))
            found += glob.glob(os.path.join(base, "ODA", "*", EXE_NAME))
            found += glob.glob(os.path.join(base, "ODAFileConverter*", EXE_NAME))
        # En yeni sürüm önce gelsin
        yield from sorted(set(found), reverse=True)
        yield from _registry_locations()
    p = shutil.which("ODAFileConverter")
    if p:
        yield p


def is_valid(path) -> bool:
    return bool(path) and Path(path).is_file() and Path(path).name.lower() == EXE_NAME.lower()


def find(saved_path=None):
    """Önce kullanıcının kaydettiği yolu, sonra standart kurulum yerlerini dener."""
    if is_valid(saved_path):
        return str(saved_path)
    for c in _candidates():
        if is_valid(c):
            return c
    return None


def dwg_version(path):
    with open(path, "rb") as f:
        head = f.read(6).decode("ascii", "replace")
    return head if head.startswith("AC") else None


def convert_to_dxf(path: str, oda_path: str, timeout: int = 240) -> Path:
    """DWG'yi geçici klasörde DXF'e çevirir, DXF yolunu döndürür (çağıran klasörü siler)."""
    before = set(glob.glob(os.path.join(tempfile.gettempdir(), "kys_dwg_*")))
    try:
        return _convert(Path(path), oda_path, timeout)
    except ConvertError:
        for d in set(glob.glob(os.path.join(tempfile.gettempdir(), "kys_dwg_*"))) - before:
            shutil.rmtree(d, ignore_errors=True)
        raise


def _convert(src: Path, oda_path: str, timeout: int) -> Path:
    ver = dwg_version(src)
    if not ver:
        raise ConvertError("Bu dosya geçerli bir DWG değil (dosya bozuk ya da uzantısı yanlış).")
    if ver not in DWG_VERSIONS and ver < "AC1012":
        raise ConvertError(f"Çok eski DWG sürümü ({ver}). AutoCAD'de yeni sürümle kaydedin.")

    tmp = Path(tempfile.mkdtemp(prefix="kys_dwg_"))
    inp, out = tmp / "in", tmp / "out"
    inp.mkdir()
    out.mkdir()
    try:
        shutil.copyfile(src, inp / "plan.dwg")
    except PermissionError as exc:
        raise ConvertError("DWG dosyası okunamadı. Dosya AutoCAD'de açıksa kapatıp tekrar deneyin.") from exc

    args = [str(oda_path), str(inp), str(out), "ACAD2018", "DXF", "0", "1", "*.DWG"]
    kw = {}
    if sys.platform == "win32":
        si = subprocess.STARTUPINFO()
        si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        si.wShowWindow = 0  # SW_HIDE
        kw = {"startupinfo": si, "creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)}
    try:
        proc = subprocess.run(args, capture_output=True, timeout=timeout, **kw)
    except subprocess.TimeoutExpired as exc:
        raise ConvertError(f"ODA File Converter {timeout} saniyede bitmedi. Dosya çok büyük olabilir.") from exc
    except OSError as exc:
        raise ConvertError(f"ODA File Converter çalıştırılamadı: {exc}") from exc

    dxfs = sorted(out.rglob("*.dxf"))
    if dxfs:
        return dxfs[0]
    err = ""
    for e in out.rglob("*.err"):
        try:
            err += e.read_text(errors="replace").strip() + " "
        except OSError:
            pass
    detail = err.strip() or (proc.stderr or b"").decode("utf-8", "replace").strip() or f"çıkış kodu {proc.returncode}"
    raise ConvertError(f"DWG, DXF'e çevrilemedi ({DWG_VERSIONS.get(ver, ver)}). ODA mesajı: {detail[:300]}")


def read_dwg(path: str, oda_path: str):
    """DWG'yi geçici DXF'e çevirip ezdxf belgesi olarak döndürür."""
    dxf = convert_to_dxf(path, oda_path)
    try:
        try:
            return ezdxf.readfile(str(dxf))
        except Exception:  # noqa: BLE001 - bozuk dosyada onarma denenir
            from ezdxf import recover

            doc, _aud = recover.readfile(str(dxf))
            return doc
    finally:
        tmp = next((q for q in dxf.parents if q.name.startswith("kys_dwg_")), None)
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)
