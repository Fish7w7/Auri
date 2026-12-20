; Explicit alternate include for an isolated native candidate. The build
; wrapper defines the directory containing the x86 Unicode DLL.
!ifndef AURI_NATIVE_UI_PLUGIN_DIR
  !error "Pass AURI_NATIVE_UI_PLUGIN_DIR for the experimental Auri installer."
!endif
!include "${PROJECT_DIR}\build\nsis\installer.nsh"
