@echo off
title Install required software (run once)
echo This installs Node.js, Python 3.12 and MongoDB. Internet is needed.
echo Click YES if Windows asks for permission.
where winget >nul 2>nul
if errorlevel 1 (
  echo winget is not available. Install these by hand:
  echo   https://nodejs.org/   https://www.python.org/downloads/release/python-31210/   https://www.mongodb.com/try/download/community
  pause
  exit /b 1
)
winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
winget install -e --id Python.Python.3.12 --accept-source-agreements --accept-package-agreements
winget install -e --id MongoDB.Server --accept-source-agreements --accept-package-agreements
echo.
echo Done. CLOSE this window, then double-click 2-RUN-PROJECT.bat
pause
