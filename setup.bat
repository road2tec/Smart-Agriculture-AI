@echo off
cd /d "%~dp0"
title Smart Agriculture - Setup
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org/ and run setup.bat again.
  pause
  exit /b 1
)
node scripts\setup.js
set RESULT=%errorlevel%
if not "%1"=="--no-pause" pause
exit /b %RESULT%
