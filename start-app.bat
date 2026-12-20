@echo off
setlocal EnableExtensions
cd /d "%~dp0"

rem =====================================================================
rem  Net Worth Tracker — source-mode launcher (Windows)
rem
rem  Prerequisites (install once):
rem    - JDK 25          https://adoptium.net  (or any JDK 25 build)
rem    - Node.js 22+     https://nodejs.org
rem    - PostgreSQL      running locally, database "networth" created
rem  Then run setup.ps1 once for your secrets (DB password, Plaid keys).
rem =====================================================================

rem --- Load .env if present (KEY=VALUE lines; # starts a comment) ---
if exist .env (
    for /f "usebackq eol=# tokens=1,* delims==" %%k in (.env) do set "%%k=%%l"
)

echo.
echo  Net Worth Tracker — launcher
echo  ============================
echo.

rem --- 1. Prerequisite checks ---
where java >nul 2>&1
if errorlevel 1 (
    echo  [MISSING] Java — install JDK 25 from https://adoptium.net then re-run.
    pause
    exit /b 1
)
where npm >nul 2>&1
if errorlevel 1 (
    echo  [MISSING] Node.js — install from https://nodejs.org then re-run.
    pause
    exit /b 1
)
echo  [ok] Java and Node found.

rem --- 2. Database reachable? ---
powershell -NoProfile -Command "$c=New-Object Net.Sockets.TcpClient; try { $c.Connect('localhost',5432); exit 0 } catch { exit 1 }"
if errorlevel 1 (
    echo.
    echo  [WARNING] Nothing is listening on localhost:5432 — is PostgreSQL running?
    echo            If your database is elsewhere, configure it in
    echo            application-local.properties ^(DB_URL/DB_USERNAME/DB_PASSWORD^).
    choice /C YN /M "  Continue anyway"
    if errorlevel 2 exit /b 1
) else (
    echo  [ok] PostgreSQL reachable on localhost:5432.
)

rem --- 3. Secrets file? ---
if not exist application-local.properties (
    echo.
    echo  No application-local.properties found — it holds your DB password
    echo  and Plaid keys ^(gitignored, never committed^).
    choice /C YN /M "  Run the setup wizard now"
    if errorlevel 2 (
        echo  Skipped — create it manually from application-local.properties.example
    ) else (
        powershell -NoProfile -ExecutionPolicy Bypass -File setup.ps1
    )
) else (
    echo  [ok] Local secrets file present.
)

rem --- 4. Frontend dependencies (first run only) ---
if not exist frontend\node_modules (
    echo.
    echo  First run — installing frontend dependencies ^(a few minutes^)...
    pushd frontend
    call npm.cmd install
    set NPM_RC=%ERRORLEVEL%
    popd
    if not "%NPM_RC%"=="0" (
        echo  npm install failed — see the messages above.
        pause
        exit /b 1
    )
)

rem --- 5. Launch backend + frontend in their own windows ---
echo.
echo  Starting backend and frontend in separate windows...
echo  Keep both windows open while using the app; close them to stop.
echo.
start "NetWorthTracker — backend" cmd /k "cd /d %~dp0backend && mvnw.cmd spring-boot:run"
start "NetWorthTracker — frontend" cmd /k "cd /d %~dp0frontend && npm.cmd start"

rem Open the browser once the frontend answers
start "" /min powershell -NoProfile -ExecutionPolicy Bypass -File scripts\wait-and-open.ps1 -Port 4200

echo  Your browser will open at http://localhost:4200 shortly.
exit /b 0