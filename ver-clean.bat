@echo off
cd /d "%~dp0"
node .agents\skills\movieengine-release-version\scripts\stamp-version.js --mode=clean %*
echo.
pause
