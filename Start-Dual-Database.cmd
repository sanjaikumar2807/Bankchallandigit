@echo off
setlocal
cd /d "%~dp0"
".venv\Scripts\python.exe" start_local_postgres.py --mysql
if errorlevel 1 pause
