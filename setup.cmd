@echo off
rem setup.cmd: sets PocketGod up on this computer, step by step (docs\setup.md). Run it again any time: it finds
rem what is there and keeps it. "setup.cmd --check" finds and reports only; "setup.cmd --answers my.json" takes
rem the answers from a file.
title PocketGod setup
cd /d "%~dp0"
call :python
if defined PY goto run
echo PocketGod needs Python 3.10 or newer, and this computer has none.
where winget >nul 2>nul
if errorlevel 1 goto nopython
choice /c YN /m "Install Python 3.13 now (from the Python Software Foundation, with winget)"
if errorlevel 2 goto nopython
winget install -e --id Python.Python.3.13 --scope user --accept-package-agreements --accept-source-agreements
call :python
if not defined PY goto nopython

:run
%PY% "launch\setup.py" %*
set "CODE=%errorlevel%"
echo.
pause
exit /b %CODE%

:python
set "PY="
py -3 -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>nul && set "PY=py -3"
if not defined PY python -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>nul && set "PY=python"
if not defined PY if exist "%LOCALAPPDATA%\Programs\Python\Launcher\py.exe" set PY="%LOCALAPPDATA%\Programs\Python\Launcher\py.exe" -3
if not defined PY for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python3*") do if exist "%%D\python.exe" set PY="%%D\python.exe"
exit /b 0

:nopython
echo Get it free from python.org (tick "Add python.exe to PATH"), then run this again.
pause
exit /b 1
