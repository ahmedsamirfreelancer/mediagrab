; After install/update: make Windows re-read the shortcut icons right away (pinned taskbar + Start menu),
; so an old cached icon doesn't linger after an update.
!macro customInstall
  nsExec::Exec '"$SYSDIR\ie4uinit.exe" -show'
!macroend
