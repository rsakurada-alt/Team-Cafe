@echo off
setlocal
cd /d "%~dp0"

set "VENV_DIR=%CD%\.venv"
set "VENV_PY=%VENV_DIR%\Scripts\python.exe"

 echo.
echo ========================================
echo            NIBBLE BUILDER
echo ========================================
echo.

if not exist "%VENV_PY%" (
    echo [1/5] Creating a local Python build environment...
    where py >nul 2>nul
    if errorlevel 1 (
        where python >nul 2>nul
        if errorlevel 1 goto :fail
        python -m venv "%VENV_DIR%"
    ) else (
        py -3 -m venv "%VENV_DIR%"
    )
    if errorlevel 1 goto :fail
) else (
    echo [1/5] Using existing local build environment.
)


echo [2/5] Installing/updating required packages...
"%VENV_PY%" -m pip install --upgrade pip
if errorlevel 1 goto :fail
"%VENV_PY%" -m pip install -r "backend\requirements.txt" pywebview pyinstaller
if errorlevel 1 goto :fail


echo [3/5] Removing previous build output...
if exist "build" rmdir /s /q "build"
if exist "dist" rmdir /s /q "dist"


echo [4/5] Building Nibble from Nibble.spec...
"%VENV_PY%" -m PyInstaller --clean --noconfirm "Nibble.spec"
if errorlevel 1 goto :fail


echo [5/5] Verifying the executable...
if not exist "dist\Nibble\Nibble.exe" (
    echo ERROR: Build finished but dist\Nibble\Nibble.exe was not found.
    goto :fail
)

echo.
echo ========================================
echo BUILD SUCCESSFUL!
echo Executable: %CD%\dist\Nibble\Nibble.exe
echo ========================================
echo.
echo Open the dist\Nibble folder and run Nibble.exe to test it.
echo Keep your local database files safe when updating the application.
echo.
pause
exit /b 0

:fail
echo.
echo ========================================
echo BUILD FAILED. Read the error above, then try again.
echo ========================================
echo.
pause
exit /b 1
