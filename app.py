"""Kamera Yerleşim ve Kör Nokta Tespit Sistemi - masaüstü giriş noktası.

Arayüz web/ klasöründeki HTML + three.js'tir; pywebview bunu Windows'ta Edge WebView2
penceresinde açar. Python tarafı yalnızca arayüzün tarayıcıda yapamadığı işleri yapar:
dosya diyalogları, DWG/DXF okuma, ODA dönüştürücü, proje ve rapor kaydetme.
"""
import json
import os
import sys
import webbrowser
from pathlib import Path

import webview

from core import converter, dxf_loader, settings
from core.ble import BleBridge
from core.relay import RelayThread

APP_TITLE = "Kamera Yerleşim ve Kör Nokta Tespit Sistemi"
PROJECT_EXT = "kyp"


def resource_path(rel: str) -> str:
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    return str(base / rel)


def _dialog(kind: str):
    # pywebview 5+: webview.FileDialog.OPEN, eski sürümler: webview.OPEN_DIALOG
    fd = getattr(webview, "FileDialog", None)
    if fd is not None:
        return getattr(fd, kind)
    return getattr(webview, f"{kind}_DIALOG")


def _write_safe(path, text):
    """Önce geçici dosyaya yazar, sonra yerine koyar: yarıda kesilen kayıt eski dosyayı bozmaz."""
    path = Path(path)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


class Api:
    """JavaScript'ten window.pywebview.api.<metot>() ile çağrılır.
    Alt çizgiyle başlayan özellikler JavaScript'e açılmaz."""

    def __init__(self):
        self._window = None
        self._project_path = None  # Ctrl+S aynı dosyaya kaydeder
        self._settings = settings.load()
        self._relay = RelayThread(settings.settings_dir() / "telefon", resource_path("web"))
        self._ble = BleBridge(self._emit, self._settings.get, self._set_setting)

    def _set_setting(self, key, value):
        self._settings[key] = value
        settings.save(self._settings)

    def _emit(self, event, payload):
        """Python'dan arayüze olay gönderir (Bluetooth ölçümü, bağlantı durumu)."""
        if self._window is None:
            return
        fn = {"measure": "__kysMeasure", "status": "__kysBleStatus"}[event]
        try:
            self._window.evaluate_js(f"window.{fn} && window.{fn}({json.dumps(payload)})")
        except Exception:  # noqa: BLE001
            pass

    # ---- durum -------------------------------------------------------------
    def get_status(self):
        oda = converter.find(self._settings.get("oda_path"))
        return {"oda_path": oda, "oda_url": converter.ODA_DOWNLOAD_URL, "desktop": True, "ble": self._ble.available}

    # ---- Bluetooth ölçüm cihazı ---------------------------------------------
    def ble_scan(self):
        return self._ble.scan()

    def ble_connect(self, address, name="", profile="auto"):
        return self._ble.connect(address, name, profile)

    def ble_disconnect(self):
        return self._ble.disconnect()

    def ble_learn(self, value_m):
        return self._ble.learn(value_m)

    # ---- telefon bağlantısı ---------------------------------------------------
    def relay_start(self):
        """Telefonların bağlanacağı sunucuyu bu bilgisayarda açar (aynı Wi-Fi)."""
        return self._relay.start()

    # ---- plan --------------------------------------------------------------
    def open_plan(self):
        result = self._window.create_file_dialog(
            _dialog("OPEN"),
            file_types=("AutoCAD çizimi (*.dwg;*.dxf)", "DXF (*.dxf)", "DWG (*.dwg)"),
        )
        if not result:
            return {"cancelled": True}
        path = result[0] if isinstance(result, (list, tuple)) else result
        return self.load_plan(path)

    def load_plan(self, path):
        oda = None
        if str(path).lower().endswith(".dwg"):
            oda = converter.find(self._settings.get("oda_path"))
            if not oda:
                return {"error": "oda_missing", "path": path, "oda_url": converter.ODA_DOWNLOAD_URL}
        try:
            return {"ok": True, "path": path, "plan": dxf_loader.load(path, oda)}
        except dxf_loader.PlanError as exc:
            if str(exc) == "ODA_MISSING":
                return {"error": "oda_missing", "path": path, "oda_url": converter.ODA_DOWNLOAD_URL}
            return {"error": "load_failed", "message": str(exc)}
        except Exception as exc:  # noqa: BLE001
            return {"error": "load_failed", "message": f"Beklenmeyen hata: {exc}"}

    # ---- ODA dönüştürücü ---------------------------------------------------
    def choose_oda(self):
        result = self._window.create_file_dialog(
            _dialog("OPEN"), file_types=("ODA File Converter (ODAFileConverter.exe)",)
        )
        if not result:
            return {"cancelled": True}
        path = result[0] if isinstance(result, (list, tuple)) else result
        if not converter.is_valid(path):
            return {"error": "Seçilen dosya ODAFileConverter.exe değil."}
        self._settings["oda_path"] = path
        settings.save(self._settings)
        return {"ok": True, "oda_path": path}

    def open_url(self, url):
        if str(url).startswith("https://"):
            webbrowser.open(url)
        return True

    # ---- proje -------------------------------------------------------------
    def save_project(self, content, suggested_name="proje", save_as=False):
        if self._project_path and not save_as:
            try:
                _write_safe(self._project_path, content)
                return {"ok": True, "path": self._project_path}
            except OSError as exc:
                return {"error": str(exc)}
        result = self._window.create_file_dialog(
            _dialog("SAVE"), save_filename=f"{suggested_name}.{PROJECT_EXT}",
            file_types=(f"Kamera projesi (*.{PROJECT_EXT})",),
        )
        if not result:
            return {"cancelled": True}
        path = result[0] if isinstance(result, (list, tuple)) else result
        if not str(path).lower().endswith(f".{PROJECT_EXT}"):
            path = f"{path}.{PROJECT_EXT}"
        try:
            _write_safe(path, content)
        except OSError as exc:
            return {"error": str(exc)}
        self._project_path = str(path)
        return {"ok": True, "path": path}

    def open_project(self):
        result = self._window.create_file_dialog(
            _dialog("OPEN"), file_types=(f"Kamera projesi (*.{PROJECT_EXT})",)
        )
        if not result:
            return {"cancelled": True}
        path = result[0] if isinstance(result, (list, tuple)) else result
        try:
            text = Path(path).read_text(encoding="utf-8")
            json.loads(text)
        except (OSError, ValueError) as exc:
            return {"error": f"Proje açılamadı: {exc}"}
        self._project_path = str(path)
        return {"ok": True, "path": path, "content": text}

    def new_project(self):
        self._project_path = None
        return True

    # ---- otomatik kayıt ve tercihler -----------------------------------------
    def autosave(self, content):
        try:
            _write_safe(settings.settings_dir() / "otomatik_kayit.kyp", content)
            return True
        except OSError:
            return False

    def load_autosave(self):
        try:
            return (settings.settings_dir() / "otomatik_kayit.kyp").read_text(encoding="utf-8")
        except (OSError, ValueError):
            return None

    def clear_autosave(self):
        (settings.settings_dir() / "otomatik_kayit.kyp").unlink(missing_ok=True)
        return True

    def get_pref(self, key):
        return (self._settings.get("prefs") or {}).get(key)

    def set_pref(self, key, value):
        self._set_setting("prefs", {**(self._settings.get("prefs") or {}), key: value})
        return True

    def save_report(self, html, suggested_name="rapor"):
        result = self._window.create_file_dialog(
            _dialog("SAVE"), save_filename=f"{suggested_name}.html",
            file_types=("HTML rapor (*.html)",),
        )
        if not result:
            return {"cancelled": True}
        path = result[0] if isinstance(result, (list, tuple)) else result
        if not str(path).lower().endswith(".html"):
            path = f"{path}.html"
        try:
            Path(path).write_text(html, encoding="utf-8")
        except OSError as exc:
            return {"error": str(exc)}
        webbrowser.open(Path(path).as_uri())
        return {"ok": True, "path": path}

    # ---- kamera kataloğu (kullanıcının düzenlediği hali) ----------------------
    def load_catalog(self):
        f = settings.settings_dir() / "catalog.json"
        try:
            return json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def save_catalog(self, items):
        f = settings.settings_dir() / "catalog.json"
        try:
            _write_safe(f, json.dumps(items, ensure_ascii=False, indent=2))
            return True
        except OSError:
            return False


def main():
    api = Api()
    window = webview.create_window(
        APP_TITLE, resource_path("web/index.html"), js_api=api,
        width=1400, height=880, min_size=(1100, 700), text_select=False,
    )
    api._window = window
    if os.environ.get("KYS_DENEME"):  # otomatik test: telefon sunucusu da açılır
        api.relay_start()
    webview.start(debug="--debug" in sys.argv)


if __name__ == "__main__":
    main()
