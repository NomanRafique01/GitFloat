!include "LogicLib.nsh"
!include "StrFunc.nsh"
!ifndef BUILD_UNINSTALLER
  ${StrStr}
!else
  ${UnStrRep}
!endif

!macro customInstall
  ; Add $INSTDIR\resources\bin to current user's PATH so `git alpha graph` works in CMD and PowerShell
  ReadRegStr $0 HKCU "Environment" "Path"
  ${If} $0 == ""
    WriteRegExpandStr HKCU "Environment" "Path" "$INSTDIR\resources\bin"
  ${Else}
    ${StrStr} $1 "$0" "$INSTDIR\resources\bin"
    ${If} $1 == ""
      WriteRegExpandStr HKCU "Environment" "Path" "$0;$INSTDIR\resources\bin"
    ${EndIf}
  ${EndIf}
  SendMessage ${HWND_BROADCAST} ${WM_WININICHANGE} 0 "STR:Environment" /TIMEOUT=5000
!macroend

!macro customUnInstall
  ReadRegStr $0 HKCU "Environment" "Path"
  ${If} $0 != ""
    ${UnStrRep} $0 "$0" ";$INSTDIR\resources\bin" ""
    ${UnStrRep} $0 "$0" "$INSTDIR\resources\bin" ""
    WriteRegExpandStr HKCU "Environment" "Path" "$0"
    SendMessage ${HWND_BROADCAST} ${WM_WININICHANGE} 0 "STR:Environment" /TIMEOUT=5000
  ${EndIf}
!macroend
