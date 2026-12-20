!include "${PROJECT_DIR}\artifacts\native-host\production\installer-generated.nsh"
; The default package never defines AURI_NATIVE_UI_PLUGIN_DIR.
!ifdef AURI_NATIVE_UI_PLUGIN_DIR
  !include "${PROJECT_DIR}\build\nsis\native-installer\bridge.nsh"
!endif

!macro customInstallMode
  ; The production host registers under HKCU. Keep fresh installs per-user.
  !ifndef BUILD_UNINSTALLER
    StrCpy $isForceCurrentInstall "1"
  !endif
!macroend

!ifndef BUILD_UNINSTALLER
  Var AuriDesktopChoice
  Var AuriDesktopCheckbox
  Var AuriDirectoryInput

  !macro customInit
    StrCpy $AuriDesktopChoice "${BST_CHECKED}"
    ; The 1.15.1 updater supplies --updated without /S.
    ${If} ${isUpdated}
      SetSilent silent
      ${If} $perUserInstallationFolder != ""
      ${AndIf} $installMode == "CurrentUser"
        StrCpy $INSTDIR $perUserInstallationFolder
      ${EndIf}
    ${EndIf}
    !ifdef AURI_NATIVE_UI_PLUGIN_DIR
      Call AuriNativeStart
    !endif
  !macroend

  !macro customWelcomePage
    !define MUI_WELCOMEPAGE_TITLE "$(AuriWelcomeTitle)"
    !define MUI_WELCOMEPAGE_TEXT "$(AuriWelcomeText)"
    !insertmacro MUI_PAGE_WELCOME
  !macroend

  !macro customPageAfterChangeDir
    Page custom AuriInstallationOptions AuriSaveInstallationOptions
  !macroend

  !macro customFinishPage
    Function StartApp
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
    FunctionEnd
    !define MUI_FINISHPAGE_TITLE "$(AuriFinishTitle)"
    !define MUI_FINISHPAGE_TEXT "$(AuriFinishText)"
    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
    !define MUI_FINISHPAGE_RUN_TEXT "$(AuriRunText)"
    !insertmacro MUI_PAGE_FINISH
  !macroend

  !macro customInstall
    !ifdef AURI_NATIVE_UI_PLUGIN_DIR
      !insertmacro AuriNativePrepareIntegration
    !endif
    !insertmacro AuriInstallNativeHost
    ${IfNot} ${Silent}
    !ifdef AURI_NATIVE_UI_PLUGIN_DIR
    ${OrIf} $AuriNativeManual == "1"
    !endif
      ${If} $AuriDesktopChoice == "${BST_UNCHECKED}"
      ${AndIf} ${FileExists} "$newDesktopLink"
        WinShell::UninstShortcut "$newDesktopLink"
        Delete "$newDesktopLink"
        System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
      ${ElseIf} $AuriDesktopChoice == "${BST_CHECKED}"
      ${AndIfNot} ${FileExists} "$newDesktopLink"
        !insertmacro addDesktopLink "false"
      ${EndIf}
    ${EndIf}
  !macroend

  !macro customHeader
    LangString AuriWelcomeTitle ${LANG_ENGLISH} "Welcome to Auri"
    LangString AuriWelcomeTitle ${LANG_PORTUGUESEBR} "Bem-vindo ao Auri"
    LangString AuriWelcomeText ${LANG_ENGLISH} "Your library for serialized stories, stored on this device."
    LangString AuriWelcomeText ${LANG_PORTUGUESEBR} "Sua biblioteca de obras seriadas, guardada neste dispositivo."
    LangString AuriOptionsTitle ${LANG_ENGLISH} "Installation options"
    LangString AuriOptionsTitle ${LANG_PORTUGUESEBR} "Opções de instalação"
    LangString AuriOptionsText ${LANG_ENGLISH} "Choose the installation folder and desktop shortcut."
    LangString AuriOptionsText ${LANG_PORTUGUESEBR} "Escolha a pasta de instalação e o atalho da Área de Trabalho."
    LangString AuriDirectoryLabel ${LANG_ENGLISH} "Installation folder"
    LangString AuriDirectoryLabel ${LANG_PORTUGUESEBR} "Pasta de instalação"
    LangString AuriBrowse ${LANG_ENGLISH} "Browse…"
    LangString AuriBrowse ${LANG_PORTUGUESEBR} "Procurar…"
    LangString AuriDesktopLabel ${LANG_ENGLISH} "Create a desktop shortcut"
    LangString AuriDesktopLabel ${LANG_PORTUGUESEBR} "Criar atalho na Área de Trabalho"
    LangString AuriExistingPath ${LANG_ENGLISH} "Auri is already installed in this folder."
    LangString AuriExistingPath ${LANG_PORTUGUESEBR} "O Auri já está instalado nesta pasta."
    LangString AuriInvalidPath ${LANG_ENGLISH} "Choose an empty folder on a local drive."
    LangString AuriInvalidPath ${LANG_PORTUGUESEBR} "Escolha uma pasta vazia em uma unidade local."
    LangString AuriFinishTitle ${LANG_ENGLISH} "Auri is installed"
    LangString AuriFinishTitle ${LANG_PORTUGUESEBR} "O Auri foi instalado"
    LangString AuriFinishText ${LANG_ENGLISH} "Click Finish to close the installer."
    LangString AuriFinishText ${LANG_PORTUGUESEBR} "Clique em Concluir para fechar o instalador."
    LangString AuriRunText ${LANG_ENGLISH} "Launch Auri"
    LangString AuriRunText ${LANG_PORTUGUESEBR} "Iniciar o Auri"

    Function AuriInstallationOptions
      ${If} $perUserInstallationFolder != ""
        StrCpy $INSTDIR $perUserInstallationFolder
      ${EndIf}
      !insertmacro MUI_HEADER_TEXT "$(AuriOptionsTitle)" "$(AuriOptionsText)"
      nsDialogs::Create 1018
      Pop $0
      ${If} $0 == error
        Abort
      ${EndIf}

      ${NSD_CreateLabel} 0 8u 100% 12u "$(AuriDirectoryLabel)"
      Pop $0
      ${NSD_CreateDirRequest} 0 24u 72% 14u "$INSTDIR"
      Pop $AuriDirectoryInput
      ${NSD_CreateBrowseButton} 75% 23u 25% 16u "$(AuriBrowse)"
      Pop $0
      ${NSD_OnClick} $0 AuriBrowseForFolder

      ; Reuse the registered location so the builder can preserve files and links.
      ${If} $perUserInstallationFolder != ""
        EnableWindow $0 0
        SendMessage $AuriDirectoryInput ${EM_SETREADONLY} 1 0
        ${NSD_CreateLabel} 0 46u 100% 14u "$(AuriExistingPath)"
        Pop $0
      ${EndIf}

      ${NSD_CreateCheckbox} 0 70u 100% 16u "$(AuriDesktopLabel)"
      Pop $AuriDesktopCheckbox
      ${NSD_SetState} $AuriDesktopCheckbox $AuriDesktopChoice
      nsDialogs::Show
    FunctionEnd

    Function AuriBrowseForFolder
      Pop $0
      ${NSD_GetText} $AuriDirectoryInput $0
      nsDialogs::SelectFolderDialog "$(AuriDirectoryLabel)" "$0"
      Pop $0
      ${If} $0 != error
        ${NSD_SetText} $AuriDirectoryInput "$0"
      ${EndIf}
    FunctionEnd

    Function AuriSaveInstallationOptions
      ${NSD_GetState} $AuriDesktopCheckbox $AuriDesktopChoice
      ${If} $perUserInstallationFolder != ""
        Return
      ${EndIf}

      ${NSD_GetText} $AuriDirectoryInput $0
      Call AuriValidateInstallationDirectory
      ${If} ${Errors}
        MessageBox MB_ICONEXCLAMATION|MB_OK "$(AuriInvalidPath)"
        ${NSD_SetFocus} $AuriDirectoryInput
        Abort
      ${EndIf}
      StrCpy $INSTDIR $0
    FunctionEnd

    ; Input and normalized output are in $0. No files are created.
    Function AuriValidateInstallationDirectory
      ; Limit to an absolute drive path. Never install into a drive root,
      ; profile data or another application's directory.
      StrCpy $1 $0 2 1
      StrCmp $1 ":\" 0 auri_invalid_folder
      ClearErrors
      GetFullPathName $0 "$0"
      IfErrors auri_invalid_folder
      StrLen $1 $0
      IntCmp $1 3 auri_invalid_folder auri_invalid_folder
      StrCpy $1 $0 3
      System::Call 'kernel32::GetDriveTypeW(w r1) i.r2'
      StrCmp $2 3 0 auri_invalid_folder
      GetFullPathName $1 "$APPDATA\Auri"
      Call AuriRejectProfilePath
      IfErrors auri_invalid_folder
      GetFullPathName $1 "$LOCALAPPDATA\Auri"
      Call AuriRejectProfilePath
      IfErrors auri_invalid_folder
      GetFullPathName $1 "$APPDATA\auri-desktop"
      Call AuriRejectProfilePath
      IfErrors auri_invalid_folder
      IfFileExists "$0\*" 0 auri_accept_folder
      FindFirst $1 $2 "$0\*"
      auri_check_contents:
        StrCmp $2 "" auri_empty_folder
        StrCmp $2 "." auri_next_entry
        StrCmp $2 ".." auri_next_entry
        FindClose $1
        Goto auri_invalid_folder
      auri_next_entry:
        FindNext $1 $2
        Goto auri_check_contents
      auri_empty_folder:
        FindClose $1
      auri_accept_folder:
        ; Reject a reparse point at the selected folder before uninstall can remove it.
        System::Call 'kernel32::GetFileAttributesW(w r0) i.r1'
        ${If} $1 != -1
          IntOp $2 $1 & 0x410
          StrCmp $2 16 0 auri_invalid_folder
        ${EndIf}
        ClearErrors
        Return
      auri_invalid_folder:
        SetErrors
    FunctionEnd

    Function AuriRejectProfilePath
      ClearErrors
      StrLen $2 $1
      StrCpy $3 $0 $2
      ${If} $3 == $1
        StrCpy $3 $0 1 $2
        ${If} $3 == ""
        ${OrIf} $3 == "\"
          SetErrors
        ${EndIf}
      ${EndIf}
    FunctionEnd

    !ifdef AURI_NATIVE_UI_PLUGIN_DIR
      !insertmacro AuriNativeFunctions
    !endif
  !macroend
!endif
