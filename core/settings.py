"""Kullanıcı ayarları (ör. ODA File Converter yolu) - %APPDATA%\\KameraYerlesim\\settings.json"""
import json
import os
import sys
from pathlib import Path


def settings_dir() -> Path:
    if sys.platform == "win32":
        base = Path(os.environ.get("APPDATA", Path.home()))
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config"))
    d = base / "KameraYerlesim"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _file() -> Path:
    return settings_dir() / "settings.json"


def load() -> dict:
    try:
        return json.loads(_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save(data: dict) -> None:
    try:
        _file().write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError:
        pass
