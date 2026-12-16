@echo off
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0..\..\GitFloat.exe" "%~dp0..\app\electron\cli\git-float.cjs" graph %*
