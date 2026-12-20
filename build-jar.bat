@echo off
setlocal EnableExtensions
cd /d "%~dp0"

rem =====================================================================
rem  Builds the single-jar artifact: the Angular frontend baked into the
rem  Spring Boot jar — API + website in one file, one port (8080).
rem
rem  Usage:
rem    build-jar.bat          builds backend\target\networth-backend-0.0.1-SNAPSHOT.jar
rem    build-jar.bat 1.2.0    also copies it to networth-1.2.0.jar (project root)
rem
rem  Run the result with:  java -jar <the jar>
rem  (application-local.properties in the working directory is still
rem   picked up for DB password / Plaid keys / JWT secret)
rem =====================================================================

set VERSION=%1

echo.
echo  [1/3] Building frontend (Angular)...
echo.
pushd frontend
call npm run build
if errorlevel 1 (
    echo.
    echo  FRONTEND BUILD FAILED - see the messages above.
    popd
    pause
    exit /b 1
)
popd

echo.
echo  [2/3] Copying site into backend static resources...
rem Clean first so old hashed assets don't accumulate between builds.
if exist "backend\src\main\resources\static" rmdir /S /Q "backend\src\main\resources\static"
mkdir "backend\src\main\resources\static"
xcopy /E /I /Y /Q "frontend\dist\frontend\browser\*" "backend\src\main\resources\static\" >nul
if errorlevel 1 (
    echo  COPY FAILED - see the messages above.
    pause
    exit /b 1
)

echo.
echo  [3/3] Packaging backend jar...
echo.
pushd backend
call mvnw.cmd package -DskipTests
if errorlevel 1 (
    echo.
    echo  BACKEND BUILD FAILED - see the messages above.
    popd
    pause
    exit /b 1
)
popd

set JAR=backend\target\networth-backend-0.0.1-SNAPSHOT.jar
if not exist "%JAR%" (
    echo  Jar not found at %JAR% - build may have succeeded oddly; check backend\target
    pause
    exit /b 1
)

echo.
if "%VERSION%"=="" (
    echo  ============================================================
    echo   Done!  Run it with:
    echo     java -jar %JAR%
    echo   Then open http://localhost:8080
    echo  ============================================================
) else (
    copy /Y "%JAR%" "networth-%VERSION%.jar" >nul
    echo  ============================================================
    echo   Done!  Versioned artifact: networth-%VERSION%.jar
    echo   Run it with:  java -jar networth-%VERSION%.jar
    echo   Then open http://localhost:8080
    echo  ============================================================
)
echo.
pause
exit /b 0