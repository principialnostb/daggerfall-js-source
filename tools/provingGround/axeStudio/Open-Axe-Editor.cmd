@echo off
setlocal
cd /d "%~dp0..\..\.."
if not defined ARENA2_PATH set "ARENA2_PATH=C:/home/Codex/dfdata/arena2"
if not defined MORROWIND_DATA set "MORROWIND_DATA=D:/Steam/steamapps/common/Morrowind/Data Files"
if not defined PLAYWRIGHT_BROWSERS_PATH set "PLAYWRIGHT_BROWSERS_PATH=%LOCALAPPDATA%/ms-playwright"
set "PG_PORT=5375"
set "GIT_CONFIG_COUNT=1"
set "GIT_CONFIG_KEY_0=safe.directory"
set "GIT_CONFIG_VALUE_0=%CD%"
if not exist ".proving-ground\axe-studio-rig.json" (
  node tools/provingGround/run.mjs axe-studio-export
  if errorlevel 1 exit /b 1
)
curl.exe --silent --fail --max-time 2 http://127.0.0.1:5378/ >nul
if errorlevel 1 (
  start "Better Axes" /min node tools/provingGround/axeStudio/server.mjs
  powershell -NoProfile -Command "foreach ($i in 1..50) { try { if ((Invoke-WebRequest -UseBasicParsing http://127.0.0.1:5378/).StatusCode -eq 200) {exit 0} } catch {}; Start-Sleep -Milliseconds 200 }; exit 1"
  if errorlevel 1 exit /b 1
)
start "" "http://127.0.0.1:5378/"
