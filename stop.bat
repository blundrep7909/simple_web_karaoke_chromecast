@echo off
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3000') do (
  if not "%%a"=="" (
    echo Menghentikan server Karaoke (PID: %%a)...
    taskkill /PID %%a /F
  )
)
timeout /t 2 /nobreak >nul
