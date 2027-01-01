@echo off
rem Keeps the Gheloo Scanner running: restarts app.js after a crash (non-zero exit code).
rem A normal shutdown (closing the GUI window or the X button) exits with code 0 and ends this
rem loop. Restarts pass --restarted so no second window opens; the open one reconnects itself.
cd /d "%~dp0"
rem First start on a PC (fresh download): fetch the one package it needs
if not exist node_modules\playwright-core call npm ci --no-audit --no-fund
node app.js %*
:loop
if %errorlevel%==0 goto :eof
echo [launcher] scanner gestopt met code %errorlevel% - herstart over 5 seconden
ping -n 6 127.0.0.1 >nul
node app.js --restarted %*
goto loop
