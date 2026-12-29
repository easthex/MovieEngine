@echo off
cd /d "%~dp0"
node server.js --open --no-cache
if errorlevel 1 pause
