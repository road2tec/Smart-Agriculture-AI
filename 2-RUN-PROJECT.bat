@echo off
cd /d "%~dp0"
title Smart Agriculture
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Run 1-INSTALL-SOFTWARE.bat first, then open this again.
  pause
  exit /b 1
)
if not exist ".run\setup.done" (
  echo First time on this laptop: setting up. This needs internet and takes some minutes.
  call "%~dp0setup.bat" --no-pause
  if errorlevel 1 (
    echo Setup failed. Read the message above, fix it and run this file again.
    pause
    exit /b 1
  )
  if not exist ".run" mkdir ".run"
  echo done> ".run\setup.done"
)
call "%~dp0start.bat"
echo.
echo Website: http://localhost:5173
pause
