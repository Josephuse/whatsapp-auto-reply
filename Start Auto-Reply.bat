@echo off
title WhatsApp Auto-Reply
cd /d "%~dp0"
REM Make sure the offline AI (Ollama) is running.
curl -s http://127.0.0.1:11434/api/version >nul 2>&1
if errorlevel 1 (
    start "" /min "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" serve
    timeout /t 3 /nobreak >nul
)
node bot.js
pause
