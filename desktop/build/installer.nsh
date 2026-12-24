; Models are offered under "Open with" only. electron-builder's own
; fileAssociations would make Spoolmark what opens them, in place of the slicer,
; so only .spoolmark is registered that way (package.json).

!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\Spoolmark.Model" "" "3D model"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Spoolmark.Model\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Spoolmark.Model\shell\open" "" "Open with Spoolmark"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Spoolmark.Model\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\.stl\OpenWithProgids" "Spoolmark.Model" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.obj\OpenWithProgids" "Spoolmark.Model" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.3mf\OpenWithProgids" "Spoolmark.Model" ""
  ; SHCNE_ASSOCCHANGED: tell Explorer now.
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)"
!macroend

!macro customUnInstall
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.stl\OpenWithProgids" "Spoolmark.Model"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.obj\OpenWithProgids" "Spoolmark.Model"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.3mf\OpenWithProgids" "Spoolmark.Model"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Spoolmark.Model"
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)"
!macroend
