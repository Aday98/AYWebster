@echo off
echo ========================================
echo  Adarsh Yalakanti Portfolio Backend
echo ========================================
echo.
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies...
  npm install
  echo.
)
if not exist .env (
  echo Creating .env from template...
  copy .env.example .env
  echo IMPORTANT: Edit .env and add your API keys!
  echo.
)
echo Starting server...
echo.
npm start
pause
