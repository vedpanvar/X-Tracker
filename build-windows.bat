@echo off
setlocal EnableExtensions EnableDelayedExpansion

title X Tracker - Windows Release Builder
cd /d "%~dp0"

set "CURRENT_STEP=Initialization"
set "TAURI_CLI=npx --yes @tauri-apps/cli@2"
if exist "desktop\node_modules\.bin\tauri.cmd" set "TAURI_CLI=node_modules\.bin\tauri.cmd"
if exist "node_modules\.bin\tauri.cmd" set "TAURI_CLI=..\node_modules\.bin\tauri.cmd"

echo.
echo ============================================================
echo   X Tracker - Windows 11 Release Build (Tauri v2)
echo ============================================================
echo.

REM ------------------------------------------------------------
REM Step 1/9: Check required tools (Node.js, npm, Rust, Cargo, MSVC)
REM ------------------------------------------------------------
set "CURRENT_STEP=1/9 - Tooling check"
echo [STEP %CURRENT_STEP%] Checking required build tools...

set "MISSING_TOOLS=0"

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js was not found in PATH.
    echo         Install Node.js LTS:  winget install OpenJS.NodeJS.LTS
    echo         Or download from:     https://nodejs.org/
    set "MISSING_TOOLS=1"
) else (
    for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"
    echo [OK] Node.js !NODE_VER!
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm was not found in PATH.
    echo         Reinstall Node.js LTS: winget install OpenJS.NodeJS.LTS
    echo         Or download from:     https://nodejs.org/
    set "MISSING_TOOLS=1"
) else (
    for /f "delims=" %%v in ('npm -v') do set "NPM_VER=%%v"
    echo [OK] npm !NPM_VER!
)

where cargo >nul 2>&1
if errorlevel 1 (
    if exist "%USERPROFILE%\.cargo\bin\cargo.exe" (
        set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
    )
)

where rustc >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Rust compiler ^(rustc^) was not found.
    echo         Install Rustup:       winget install Rustlang.Rustup
    echo         Or download from:     https://rustup.rs/
    echo         Choose the default MSVC toolchain on Windows.
    set "MISSING_TOOLS=1"
) else (
    for /f "delims=" %%v in ('rustc --version') do set "RUST_VER=%%v"
    echo [OK] !RUST_VER!
)

where cargo >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Cargo was not found in PATH.
    echo         Reinstall Rustup:     winget install Rustlang.Rustup
    echo         Or download from:     https://rustup.rs/
    set "MISSING_TOOLS=1"
) else (
    for /f "delims=" %%v in ('cargo --version') do set "CARGO_VER=%%v"
    echo [OK] !CARGO_VER!
)

set "MSVC_OK=0"
where cl >nul 2>&1
if not errorlevel 1 set "MSVC_OK=1"

if "!MSVC_OK!"=="0" (
    set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
    if exist "!VSWHERE!" (
        for /f "usebackq delims=" %%i in (`"!VSWHERE!" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do (
            if exist "%%i" set "MSVC_OK=1"
        )
    )
)

if "!MSVC_OK!"=="0" (
    echo [ERROR] Visual Studio C++ Build Tools were not detected.
    echo         Install Build Tools:  winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
    echo         Or download from:     https://visualstudio.microsoft.com/visual-cpp-build-tools/
    echo         Select: "Desktop development with C++" and Windows 10/11 SDK.
    set "MISSING_TOOLS=1"
) else (
    echo [OK] Visual Studio C++ Build Tools detected
)

if "!MISSING_TOOLS!"=="1" (
    echo.
    echo [ERROR] Install the missing tool^(s^) listed above, open a new PowerShell window,
    echo         and re-run .\build-windows.bat
    goto :fail
)

REM ------------------------------------------------------------
REM Step 2/9: Install frontend dependencies cleanly with npm ci
REM ------------------------------------------------------------
set "CURRENT_STEP=2/9 - Frontend dependencies"
echo.
if not exist "package-lock.json" (
    echo [ERROR] package-lock.json is missing from the project root.
    echo         Restore package-lock.json from the downloaded X Tracker release
    echo         before running .\build-windows.bat ^(never skip lockfile validation^).
    goto :fail
)

set "NEED_INSTALL=0"
if not exist "node_modules" set "NEED_INSTALL=1"
if not exist "node_modules\.package-lock.json" set "NEED_INSTALL=1"
if not exist "node_modules\.bin\tsx.cmd" set "NEED_INSTALL=1"
if not exist "node_modules\.bin\tsc.cmd" set "NEED_INSTALL=1"
if not exist "node_modules\.bin\vite.cmd" set "NEED_INSTALL=1"
if "!NEED_INSTALL!"=="0" (
    call npm ls --depth=0 >nul 2>&1
    if errorlevel 1 set "NEED_INSTALL=1"
)
if "!NEED_INSTALL!"=="0" (
    node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json','utf8'));const l=JSON.parse(fs.readFileSync('package-lock.json','utf8'));const eq=(a,b)=>{a=a||{};b=b||{};const k=[...new Set([...Object.keys(a),...Object.keys(b)])];return k.every(x=>a[x]===b[x]);};process.exit(eq(p.dependencies,l.packages[''].dependencies)&&eq(p.devDependencies,l.packages[''].devDependencies)?0:1);" >nul 2>&1
    if errorlevel 1 set "NEED_INSTALL=1"
)

if "!NEED_INSTALL!"=="1" (
    echo [STEP %CURRENT_STEP%] Installing dependencies cleanly with npm ci...
    call npm ci
    if errorlevel 1 (
        echo [ERROR] npm ci failed.
        echo         Possible causes:
        echo           - package.json and package-lock.json are missing entries or out of sync.
        echo           - package-lock.json is invalid or corrupted from an incomplete download.
        echo           - Network/registry access failed while downloading packages.
        echo         This script intentionally does NOT fall back to npm install, --force,
        echo         or --legacy-peer-deps. Restore the matching release files and re-run.
        goto :fail
    )
    echo [OK] Dependencies installed via npm ci
) else (
    echo [OK] %CURRENT_STEP%: node_modules already synchronized ^(skipping npm ci^)
)

REM ------------------------------------------------------------
REM Step 3/9: Validate permanent OAuth configuration (no secrets printed)
REM ------------------------------------------------------------
set "CURRENT_STEP=3/9 - OAuth configuration validation"
echo.
echo [STEP %CURRENT_STEP%] Validating permanent Desktop OAuth configuration...
call npm run validate:oauth
if errorlevel 1 (
    echo [ERROR] OAuth configuration validation failed.
    echo         Fix the issue reported above and re-run .\build-windows.bat
    goto :fail
)

REM ------------------------------------------------------------
REM Step 4/9: Run frontend unit tests
REM ------------------------------------------------------------
set "CURRENT_STEP=4/9 - Frontend tests"
echo.
echo [STEP %CURRENT_STEP%] Running frontend unit tests...
call npm test
if errorlevel 1 (
    echo [ERROR] Frontend tests failed. Resolve the failing test^(s^) above and retry.
    goto :fail
)
echo [OK] Frontend tests passed

REM ------------------------------------------------------------
REM Step 5/9: Run TypeScript type checks
REM ------------------------------------------------------------
set "CURRENT_STEP=5/9 - TypeScript checks"
echo.
echo [STEP %CURRENT_STEP%] Running TypeScript checks...
call npm run lint
if errorlevel 1 (
    echo [ERROR] TypeScript check failed. Resolve the compiler error^(s^) above and retry.
    goto :fail
)
echo [OK] TypeScript checks passed

REM ------------------------------------------------------------
REM Step 6/9: Build production frontend
REM ------------------------------------------------------------
set "CURRENT_STEP=6/9 - Frontend production build"
echo.
echo [STEP %CURRENT_STEP%] Building production frontend...
call npm run build
if errorlevel 1 (
    echo [ERROR] Frontend build failed. Resolve the build error^(s^) above and retry.
    goto :fail
)
call :verify_nonzero "dist\index.html"
if errorlevel 1 (
    echo [ERROR] dist\index.html was not produced or is empty after npm run build.
    goto :fail
)
echo [OK] Production frontend built to dist\

REM ------------------------------------------------------------
REM Step 7/9: Run Rust tests
REM ------------------------------------------------------------
set "CURRENT_STEP=7/9 - Rust tests"
echo.
echo [STEP %CURRENT_STEP%] Running Rust unit tests...
cargo test --manifest-path desktop\src-tauri\Cargo.toml
if errorlevel 1 (
    echo [ERROR] Rust tests failed. Resolve the failing test^(s^) above and retry.
    goto :fail
)
echo [OK] Rust tests passed

REM ------------------------------------------------------------
REM Step 8/9: Build Tauri v2 app and package Windows installers
REM ------------------------------------------------------------
set "CURRENT_STEP=8/9 - Tauri NSIS installer build"
echo.
echo [STEP %CURRENT_STEP%] Compiling X Tracker ^(Tauri v2 / Rust^) and packaging NSIS installer...
echo        First compile may take several minutes while crates download.
echo.

pushd desktop
call !TAURI_CLI! build --bundles nsis
set "NSIS_EXIT=!ERRORLEVEL!"
popd

if not "!NSIS_EXIT!"=="0" (
    echo.
    echo [ERROR] Tauri NSIS build failed with exit code !NSIS_EXIT!.
    echo         Review the error output above or check README.md troubleshooting.
    goto :fail
)

set "SOURCE_NSIS="
for /f "delims=" %%f in ('dir /b /a-d /o-d "desktop\src-tauri\target\release\bundle\nsis\*setup.exe" 2^>nul') do (
    if not defined SOURCE_NSIS set "SOURCE_NSIS=desktop\src-tauri\target\release\bundle\nsis\%%f"
)
if not defined SOURCE_NSIS (
    echo [ERROR] NSIS installer ^(*setup.exe^) was not found under desktop\src-tauri\target\release\bundle\nsis\
    goto :fail
)
call :verify_nonzero "!SOURCE_NSIS!"
if errorlevel 1 (
    echo [ERROR] Generated NSIS installer "!SOURCE_NSIS!" is missing or empty.
    goto :fail
)
echo [OK] NSIS installer built: !SOURCE_NSIS!

REM Optional MSI installer (reuses compiled Rust release binary)
set "SOURCE_MSI="
echo.
echo [INFO] Attempting optional WiX MSI installer build...
pushd desktop
call !TAURI_CLI! build --bundles msi
set "MSI_EXIT=!ERRORLEVEL!"
popd
if "!MSI_EXIT!"=="0" (
    for /f "delims=" %%f in ('dir /b /a-d /o-d "desktop\src-tauri\target\release\bundle\msi\*.msi" 2^>nul') do (
        if not defined SOURCE_MSI set "SOURCE_MSI=desktop\src-tauri\target\release\bundle\msi\%%f"
    )
    if defined SOURCE_MSI (
        call :verify_nonzero "!SOURCE_MSI!"
        if errorlevel 1 set "SOURCE_MSI="
    )
) else (
    echo [WARN] Optional MSI build failed ^(exit code !MSI_EXIT!^). Continuing with NSIS installer.
)

REM ------------------------------------------------------------
REM Step 9/9: Copy verified artifacts into release\ without wiping old builds first
REM ------------------------------------------------------------
set "CURRENT_STEP=9/9 - Copy release artifacts"
echo.
echo [STEP %CURRENT_STEP%] Copying verified artifacts into release\ ...
if not exist "release" mkdir "release"
if errorlevel 1 (
    echo [ERROR] Could not create release\ directory.
    goto :fail
)

call :copy_verified "!SOURCE_NSIS!" "release\X-Tracker-Setup.exe"
if errorlevel 1 (
    echo [ERROR] Failed to copy or verify release\X-Tracker-Setup.exe.
    goto :fail
)
call :verify_nonzero "release\X-Tracker-Setup.exe"
if errorlevel 1 (
    echo [ERROR] Final installer release\X-Tracker-Setup.exe is missing or empty.
    goto :fail
)

set "OUT_MSI="
if defined SOURCE_MSI (
    call :copy_verified "!SOURCE_MSI!" "release\X-Tracker.msi"
    if not errorlevel 1 (
        call :verify_nonzero "release\X-Tracker.msi"
        if not errorlevel 1 set "OUT_MSI=release\X-Tracker.msi"
    )
)

set "OUT_EXE="
set "SOURCE_EXE=desktop\src-tauri\target\release\x-tracker.exe"
if exist "!SOURCE_EXE!" (
    call :verify_nonzero "!SOURCE_EXE!"
    if not errorlevel 1 (
        if not exist "release\portable" mkdir "release\portable"
        call :copy_verified "!SOURCE_EXE!" "release\portable\X-Tracker.exe"
        if not errorlevel 1 (
            call :verify_nonzero "release\portable\X-Tracker.exe"
            if not errorlevel 1 (
                set "OUT_EXE=release\portable\X-Tracker.exe"
                > "release\portable\README-PORTABLE.txt" (
                    echo X Tracker - Portable Executable
                    echo =================================
                    echo.
                    echo This executable requires the Microsoft Edge WebView2 Runtime.
                    echo Windows 11 includes WebView2 by default. If missing, install from:
                    echo   https://developer.microsoft.com/microsoft-edge/webview2/
                    echo.
                    echo For guided installation with Start Menu and Desktop shortcuts,
                    echo run release\X-Tracker-Setup.exe instead.
                )
            )
        )
    )
)

for %%f in ("release\X-Tracker-Setup.exe") do set "NSIS_BYTES=%%~zf"

echo.
echo ============================================================
echo   BUILD SUCCEEDED
echo ============================================================
echo.
echo   NSIS Installer : %CD%\release\X-Tracker-Setup.exe ^(!NSIS_BYTES! bytes^)
if defined OUT_MSI (
    for %%f in ("release\X-Tracker.msi") do echo   MSI Installer  : %CD%\release\X-Tracker.msi ^(%%~zf bytes^)
) else (
    echo   MSI Installer  : ^(not generated^)
)
if defined OUT_EXE (
    for %%f in ("release\portable\X-Tracker.exe") do echo   Portable EXE   : %CD%\release\portable\X-Tracker.exe ^(%%~zf bytes^)
) else (
    echo   Portable EXE   : ^(not generated^)
)
echo.
echo   Run release\X-Tracker-Setup.exe to install X Tracker.
echo.
exit /b 0

REM ------------------------------------------------------------
REM Helpers
REM ------------------------------------------------------------
:verify_nonzero
if "%~1"=="" exit /b 1
if not exist "%~1" exit /b 1
set "CHECK_SIZE=%~z1"
if not defined CHECK_SIZE exit /b 1
if "%CHECK_SIZE%"=="0" exit /b 1
exit /b 0

:copy_verified
set "COPY_SRC=%~1"
set "COPY_DST=%~2"
set "COPY_TMP=%COPY_DST%.tmp"
if exist "%COPY_TMP%" del /F /Q "%COPY_TMP%" >nul 2>&1
copy /Y "%COPY_SRC%" "%COPY_TMP%" >nul
if errorlevel 1 (
    if exist "%COPY_TMP%" del /F /Q "%COPY_TMP%" >nul 2>&1
    exit /b 1
)
call :verify_nonzero "%COPY_TMP%"
if errorlevel 1 (
    if exist "%COPY_TMP%" del /F /Q "%COPY_TMP%" >nul 2>&1
    exit /b 1
)
move /Y "%COPY_TMP%" "%COPY_DST%" >nul
if errorlevel 1 (
    if exist "%COPY_TMP%" del /F /Q "%COPY_TMP%" >nul 2>&1
    exit /b 1
)
exit /b 0

:fail
echo.
echo ============================================================
echo   BUILD FAILED at: %CURRENT_STEP%
echo ============================================================
echo.
echo   Existing files inside release\ ^(if any^) were left untouched.
echo.
exit /b 1
