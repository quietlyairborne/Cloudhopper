@echo off
title Cloudhopper V2.0 - Offline Local Server
cd /d "%~dp0"

echo ==================================================
echo   Cloudhopper V2.0 - WebGL 3D Flight Simulator
echo   Starting offline local server on port 8088...
echo   Press Ctrl+C in this window to stop the server.
echo ==================================================
echo.

set "PY_CMD="
where python >nul 2>nul && set "PY_CMD=python"
if not defined PY_CMD where py >nul 2>nul && set "PY_CMD=py -3"
if not defined PY_CMD where python3 >nul 2>nul && set "PY_CMD=python3"

if not defined PY_CMD goto :no_python

echo Opening http://localhost:8088 in your browser...
start "" http://localhost:8088
%PY_CMD% serve.py 8088
pause
exit /b 0

:no_python
echo [ERROR] Python 3 not found in PATH.
echo Please install Python 3, or open index.html via VS Code Live Server.
pause
exit /b 1
