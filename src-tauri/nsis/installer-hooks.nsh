; KomaBind NSIS installer hook (bundle.windows.nsis.installerHooks).
;
; In-app updates run the installer in passive/silent mode with /UPDATE. Tauri's
; NSIS template intentionally skips creating the desktop and Start Menu
; shortcuts in update mode (CreateOrUpdateDesktopShortcut returns early when
; $UpdateMode = 1), so the existing .lnk files are kept and only the executable
; is replaced in place. Windows Explorer caches shortcut and executable icons by
; path and keeps showing the old logo until the shell is told to refresh.
;
; Post-install runs after files, registry entries and shortcuts are handled in
; both fresh installs and updates. Tell the shell that the executable changed
; (SHCNE_UPDATEITEM) and that the desktop and Start Menu folders need to
; re-query their icons (SHCNE_UPDATEDIR), then flush the association cache as a
; fallback. Without this, the desktop shortcut keeps the old icon until the
; user clears the Windows icon cache manually or restarts Explorer.
;
; Flags: SHCNF_PATHW (0x0005) | SHCNF_FLUSH (0x1000) = 0x1005.
!macro NSIS_HOOK_POSTINSTALL
  System::Call 'shell32::SHChangeNotify(i, i, t, p) (0x00002000, 0x1005, "$INSTDIR\${MAINBINARYNAME}.exe", 0)'
  System::Call 'shell32::SHChangeNotify(i, i, t, p) (0x00001000, 0x1005, "$DESKTOP", 0)'
  System::Call 'shell32::SHChangeNotify(i, i, t, p) (0x00001000, 0x1005, "$SMPROGRAMS", 0)'
  System::Call 'shell32::SHChangeNotify(i, i, i, i) (0x08000000, 0x1000, 0, 0)'
!macroend
