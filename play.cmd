@echo off
rem play.cmd: opens PocketGod on this computer (its window stays open while your phone uses it).
title PocketGod
cd /d "%~dp0"
set "PY="
py -3 -c "" >nul 2>nul && set "PY=py -3"
if not defined PY python -c "" >nul 2>nul && set "PY=python"
if not defined PY (
  echo PocketGod needs Python 3.10 or newer on this computer, and it is not installed.
  echo Get it free from python.org, then open this again.
  pause
  exit /b 1
)
%PY% "launch\serve.py"
if errorlevel 1 pause
