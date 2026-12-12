@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动 rxsend整合工具 窗口...
python -m neoprobe --desktop
if errorlevel 1 (
  echo.
  echo 启动失败。请确认已安装 Python 3.10+ 并已加入 PATH，
  echo 或者直接双击 dist\rxsend整合工具.exe。
  pause
)
