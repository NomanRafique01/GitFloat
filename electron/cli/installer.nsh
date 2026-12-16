!macro customInstall
  ; Add $INSTDIR\resources\bin to current user's PATH so `git float graph` works in CMD and PowerShell
  ReadRegStr $0 HKCU "Environment" "Path"
  StrCmp $0 "" 0 +3
    WriteRegExpandStr HKCU "Environment" "Path" "$INSTDIR\resources\bin"
    Goto +5
  Push "$0"
  Push "$INSTDIR\resources\bin"
  Call StrStr
  Pop $1
  StrCmp $1 "" 0 +2
    WriteRegExpandStr HKCU "Environment" "Path" "$0;$INSTDIR\resources\bin"
  SendMessage ${HWND_BROADCAST} ${WM_WININICHANGE} 0 "STR:Environment" /TIMEOUT=5000
!macroend

!macro customUnInstall
  ReadRegStr $0 HKCU "Environment" "Path"
  StrCmp $0 "" +6
    Push "$0"
    Push ";$INSTDIR\resources\bin"
    Call un.StrRep
    Pop $0
    Push "$0"
    Push "$INSTDIR\resources\bin"
    Call un.StrRep
    Pop $0
    WriteRegExpandStr HKCU "Environment" "Path" "$0"
    SendMessage ${HWND_BROADCAST} ${WM_WININICHANGE} 0 "STR:Environment" /TIMEOUT=5000
!macroend
