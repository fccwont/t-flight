@echo off
rem Starts the local server and opens the F-22A Raptor + aircraft carrier simulator. Keep this window open while flying.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is required: https://nodejs.org & pause & exit /b)
start "" http://localhost:8080/f22.html
node serve.js 8080
