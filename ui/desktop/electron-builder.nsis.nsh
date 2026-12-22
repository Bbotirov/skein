# Per-user only: force the current-user mode so the wizard never offers a per-machine install.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

# The "Start with Windows" setting writes this value; an update keeps it.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Skein"
  ${endIf}
!macroend
