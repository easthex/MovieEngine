@echo off
cd /d "%~dp0"
node .agents\skills\movieengine-release-version\scripts\stamp-version.js --mode=assets %*
echo.
pause
