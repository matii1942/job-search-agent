@echo off
REM Corre los dos agentes y abre los reportes. Va en la raiz del repositorio (carpeta scripts).
REM Uso:  correr-agentes.bat                -> corre siempre
REM       correr-agentes.bat si-no-corrio   -> corre solo si hoy todavia no corrio (tarea de respaldo)

set "RAIZ=%~dp0.."
set "MARCA=%RAIZ%\ultima-corrida.txt"
set "HOY=%date%"

if /i not "%~1"=="si-no-corrio" goto correr
if not exist "%MARCA%" goto correr
set /p ULTIMA=<"%MARCA%"
if "%ULTIMA%"=="%HOY%" exit /b 0

:correr
for %%A in (enfermeria programacion) do (
  pushd "%RAIZ%\%%A"
  echo ===== %date% %time% ===== >> log.txt
  python agente.py >> log.txt 2>&1
  start "" "reporte.html"
  popd
)

>"%MARCA%" echo %HOY%
