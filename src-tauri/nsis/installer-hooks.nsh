; KomaBind NSIS installer hooks (bundle.windows.nsis.installerHooks).
;
; In-app updates run the installer via tauri-plugin-updater with
; `/P /UPDATE /R /ARGS ...`. Tauri's CreateOrUpdateDesktopShortcut and
; CreateOrUpdateStartMenuShortcut return early when $UpdateMode = 1, so only
; the executable is replaced in place and the existing .lnk files are kept.
; The app icon changed to a rounded logo in v0.1.4, so Windows Explorer keeps
; showing the old icon from the stale shortcut and its icon cache.
;
; In update mode, recreate the default desktop and Start Menu shortcuts so
; their .lnk files are rewritten and the new executable icon is resolved,
; then notify the shell to refresh the icon cache. Honor /NS (no shortcuts).

!macro NSIS_HOOK_POSTINSTALL
  ${If} $NoShortcutMode != 1
    ${If} $UpdateMode = 1
      !if "${STARTMENUFOLDER}" != ""
        CreateDirectory "$SMPROGRAMS\$AppStartMenuFolder"
        CreateShortcut "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
        !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
      !else
        CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
        !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      !endif

      CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      !insertmacro SetLnkAppUserModelId "$DESKTOP\${PRODUCTNAME}.lnk"
    ${EndIf}
  ${EndIf}

  ; SHCNE_UPDATEITEM = 0x00002000, SHCNE_UPDATEDIR = 0x00001000
  ; SHCNF_PATHW = 0x0005 | SHCNF_FLUSH = 0x1000 -> 0x1005
  System::Call 'shell32::SHChangeNotify(i, i, t, p) (0x00002000, 0x1005, "$INSTDIR\${MAINBINARYNAME}.exe", 0)'
  System::Call 'shell32::SHChangeNotify(i, i, t, p) (0x00002000, 0x1005, "$DESKTOP\${PRODUCTNAME}.lnk", 0)'
  System::Call 'shell32::SHChangeNotify(i, i, t, p) (0x00001000, 0x1005, "$DESKTOP", 0)'
  System::Call 'shell32::SHChangeNotify(i, i, t, p) (0x00001000, 0x1005, "$SMPROGRAMS", 0)'
  ; SHCNE_ASSOCCHANGED = 0x08000000 | SHCNF_IDLIST = 0x0000 | SHCNF_FLUSH = 0x1000
  System::Call 'shell32::SHChangeNotify(i, i, i, i) (0x08000000, 0x1000, 0, 0)'
!macroend
