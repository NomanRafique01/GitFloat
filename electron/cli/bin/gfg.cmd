@echo off
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0..\..\Git Alpha.exe" "%~dp0..\app\electron\cli\git-alpha.cjs" graph %*
