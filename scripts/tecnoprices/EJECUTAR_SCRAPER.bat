@echo off
echo ========================================
echo   TECNOPRICES SCRAPER - Montec
echo ========================================
echo.
cd /d "%~dp0"
node scrape_tecnoprices.cjs
echo.
echo ========================================
echo   Listo! El Excel fue guardado aqui:
echo   %~dp0
echo ========================================
pause
