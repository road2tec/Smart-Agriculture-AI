@echo off
cd /d "%~dp0"
title Smart Agriculture - Start
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Run setup.bat for instructions.
  pause
  exit /b 1
)
node scripts\start.js %*
if errorlevel 1 pause
