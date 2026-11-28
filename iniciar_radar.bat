@echo off
title Radar de Investimentos
echo ====================================================
echo   RADAR DE INVESTIMENTOS - Inicializacao Local
echo ====================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERRO] Node.js nao encontrado no PATH. Instale Node.js 20+ e tente novamente.
    pause
    exit /b 1
)

if not exist node_modules (
    echo Instalando dependencias do projeto...
    call npm install
)

echo Iniciando servidor em http://localhost:3000 ...
start "" http://localhost:3000
call npm run dev
pause
