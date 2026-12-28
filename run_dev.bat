@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === Kamera Yerlesim Sistemi (gelistirme modu) ===
where python >nul 2>nul
if errorlevel 1 (
  echo Python bulunamadi. python.org adresinden Python 3.12 kurun ve "Add python.exe to PATH" secenegini isaretleyin.
  pause
  exit /b 1
)
if not exist .venv (
  echo [1/3] Sanal ortam olusturuluyor...
  python -m venv .venv
)
call .venv\Scripts\activate.bat
echo [2/3] Paketler kontrol ediliyor / indiriliyor (ilk seferde birkac dakika surer)...
python -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 ( echo Paket kurulumu basarisiz. Internet baglantisini kontrol edin. & pause & exit /b 1 )
echo [3/3] Program aciliyor...
rem --debug: sag tik -> Inspect ile gelistirici araclari acilir
python app.py --debug
if errorlevel 1 pause
