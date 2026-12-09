@echo off
rem Shared launcher: makes sure Node.js 22+ exists, then runs scripts\setup.mjs.
rem Kept ASCII-only on purpose (cmd.exe mangles non-ASCII in .bat files).
setlocal
cd /d "%~dp0.."

call :checknode
if not errorlevel 1 goto run

echo.
echo Node.js 22 or newer is required. Installing it with winget...
echo (If Windows asks for permission, click Yes.)
echo.
winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
winget upgrade -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements >nul 2>nul
set "PATH=%ProgramFiles%\nodejs;%PATH%"

call :checknode
if not errorlevel 1 goto run

echo.
echo Could not install Node.js automatically.
echo Please install the "LTS" version from https://nodejs.org/ and run this file again.
start "" "https://nodejs.org/"
pause
exit /b 1

:run
node scripts\setup.mjs %*
echo.
pause
exit /b

:checknode
where node >nul 2>nul || exit /b 1
node -e "process.exit(+process.versions.node.split('.')[0] >= 22 ? 0 : 1)"
exit /b
