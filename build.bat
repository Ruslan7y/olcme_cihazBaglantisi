@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === Kamera Yerlesim Sistemi - EXE derleme ===

where python >nul 2>nul
if errorlevel 1 (
  echo Python bulunamadi. python.org adresinden Python 3.11 veya ustunu kurun ve "Add python.exe to PATH" secenegini isaretleyin.
  pause
  exit /b 1
)

if not exist .venv (
  echo Sanal ortam olusturuluyor...
  python -m venv .venv
)
call .venv\Scripts\activate.bat

python -m pip install --upgrade pip
pip install -r requirements.txt pyinstaller
if errorlevel 1 ( echo Paket kurulumu basarisiz. & pause & exit /b 1 )

pyinstaller --noconfirm --clean --onefile --windowed ^
  --name KameraYerlesim ^
  --add-data "web;web" ^
  --collect-all ezdxf ^
  --collect-all webview ^
  --collect-all bleak ^
  --collect-submodules websockets ^
  --collect-submodules winrt ^
  app.py
if errorlevel 1 ( echo Derleme basarisiz. & pause & exit /b 1 )

echo.
echo Hazir: dist\KameraYerlesim.exe
pause
