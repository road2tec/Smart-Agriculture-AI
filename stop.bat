@echo off
cd /d "%~dp0"
node scripts\stop.js
if not "%1"=="--no-pause" pause
