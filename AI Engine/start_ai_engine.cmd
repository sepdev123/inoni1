@echo off
setlocal
cd /d "%~dp0"

set "PYTHON=.venv\Scripts\python.exe"
if not exist "%PYTHON%" (
  echo The AI Engine virtual environment is missing.
  echo Follow the Quick start instructions in README.md first.
  pause
  exit /b 1
)

curl.exe --fail --silent --max-time 2 http://127.0.0.1:8001/health | findstr /c:"offline_conversation_enabled" >nul 2>nul
if not errorlevel 1 (
  echo AI Engine with offline conversation support is already responding on port 8001.
  exit /b 0
)

curl.exe --fail --silent --max-time 2 http://127.0.0.1:8001/health >nul 2>nul
if not errorlevel 1 (
  echo An older AI Engine is responding on port 8001.
  echo Stop only the confirmed stale AI Engine process, then run this script again.
  exit /b 1
)

start "FKAMS AI Engine" /min "%PYTHON%" -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
for /L %%I in (1,1,30) do (
  curl.exe --fail --silent --max-time 2 http://127.0.0.1:8001/health >nul 2>nul
  if not errorlevel 1 (
    echo AI Engine is ready on http://127.0.0.1:8001.
    exit /b 0
  )
  ping.exe -n 2 127.0.0.1 >nul
)

echo AI Engine did not become ready. Check the AI Engine window and port 8001.
pause
exit /b 1
