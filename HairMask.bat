@echo off
title HairMask
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Ambiente non installato: esegui prima setup.bat
  pause
  exit /b 1
)
".venv\Scripts\python.exe" app.py
if errorlevel 1 pause
