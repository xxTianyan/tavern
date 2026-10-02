@echo off
rem Runs Tavern and starts it again whenever it stops (e.g. after update.bat), until stop.bat.
chcp 65001 >nul
cd /d "%~dp0.."
if exist data\stop del data\stop
:loop
node server/main.ts >> data\server.log 2>&1
if exist data\stop goto end
ping -n 4 127.0.0.1 >nul
goto loop
:end
del data\stop
