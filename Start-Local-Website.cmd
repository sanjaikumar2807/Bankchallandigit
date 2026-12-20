@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo Python virtual environment not found. Follow the setup in README.md first.
    pause
    exit /b 1
)

".venv\Scripts\python.exe" start_local_postgres.py
set "challan_exit_code=%ERRORLEVEL%"
if not "%challan_exit_code%"=="0" pause
exit /b %challan_exit_code%
