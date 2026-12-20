@echo off
setlocal EnableExtensions
cd /d "%~dp0"

rem =====================================================================
rem  Starts the Cloudflare tunnel (see DEPLOY.md for the one-time setup:
rem  login, tunnel create, route dns, cloudflared.yml, Access policy).
rem  Keep this window open while the site should be reachable.
rem =====================================================================

if not exist cloudflared.yml (
    echo  cloudflared.yml not found.
    echo  Follow DEPLOY.md steps 1-4 first, then copy cloudflared.yml.example
    echo  to cloudflared.yml and fill in your tunnel ID + hostname.
    pause
    exit /b 1
)

if not exist cloudflared.exe (
    echo  cloudflared.exe not found in this folder.
    echo  Download it from https://github.com/cloudflare/cloudflared/releases
    pause
    exit /b 1
)

echo.
echo  Starting tunnel... the site is live while this window stays open.
echo  (Ctrl+C or closing this window takes it offline.)
echo.
cloudflared.exe --config cloudflared.yml tunnel run networth360

echo.
echo  Tunnel stopped.
pause