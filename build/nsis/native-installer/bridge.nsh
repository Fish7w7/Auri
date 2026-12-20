; Enabled only for isolated builds with AURI_NATIVE_UI_PLUGIN_DIR defined.
!ifndef BUILD_UNINSTALLER
  !addplugindir /x86-unicode "${AURI_NATIVE_UI_PLUGIN_DIR}"
  Var AuriNativeManual
  Var AuriNativeExisting
  Var AuriNativePreviousVersion
  Var AuriNativePath
  ; CHECK_APP_RUNNING declares its fallback variables only once.
  !include "getProcessInfo.nsh"
  Var pid

  !macro customCheckAppRunning
    ; Manual preflight waits for the user to close Auri.
    ; Automatic updates keep the builder's existing process checks.
    ${If} $AuriNativeManual != "1"
      !insertmacro IS_POWERSHELL_AVAILABLE
      !insertmacro _CHECK_APP_RUNNING
    ${EndIf}
  !macroend

  !macro AuriNativePrepareIntegration
    ${If} $AuriNativeManual == "1"
      AuriInstallerUI::Integrate /NOUNLOAD
      Pop $0
      ${If} $0 != "ok"
        SetErrorLevel 2
        Abort
      ${EndIf}
    ${EndIf}
  !macroend

  !macro AuriNativeFunctions
    LangString AuriNativeRunning ${LANG_ENGLISH} "Close Auri and try again. The installed files have not been changed."
    LangString AuriNativeRunning ${LANG_PORTUGUESEBR} "Feche o Auri e tente novamente. Os arquivos instalados ainda não foram alterados."
    LangString AuriNativeCheck ${LANG_ENGLISH} "Setup could not check whether Auri is running. Close Auri and try again."
    LangString AuriNativeCheck ${LANG_PORTUGUESEBR} "O assistente não conseguiu verificar se o Auri está em execução. Feche o Auri e tente novamente."
    LangString AuriNativeFolderAccess ${LANG_ENGLISH} "Choose an accessible folder on a local drive, without shortcuts or junctions in the path."
    LangString AuriNativeFolderAccess ${LANG_PORTUGUESEBR} "Escolha uma pasta acessível em uma unidade local, sem atalhos ou junções no caminho."
    LangString AuriNativeFailure ${LANG_ENGLISH} "Setup could not complete the installation. Check the error reported by Windows or Setup before running the installer again."
    LangString AuriNativeFailure ${LANG_PORTUGUESEBR} "A instalação não pôde ser concluída. Confira o erro informado pelo Windows ou pelo instalador antes de executar o Setup novamente."
    LangString AuriNativeMissing ${LANG_ENGLISH} "Setup could not verify the Auri executable, uninstaller or browser integration. Run Setup again to repair the installation."
    LangString AuriNativeMissing ${LANG_PORTUGUESEBR} "O assistente não conseguiu verificar o executável do Auri, o desinstalador ou a integração com navegadores. Execute o Setup novamente para reparar a instalação."
    LangString AuriNativeUnavailable ${LANG_ENGLISH} "The Auri Setup window could not open."
    LangString AuriNativeUnavailable ${LANG_PORTUGUESEBR} "A janela de instalação do Auri não pôde ser aberta."

    Function AuriNativeStart
      ; The 1.15.1 updater omits /S. Both paths return before extracting the DLL.
      ${If} ${Silent}
      ${OrIf} ${isUpdated}
        Return
      ${EndIf}
      ; Preserve the Electron Builder fallback for installations in machine scope.
      ${If} $installMode != "CurrentUser"
      ${OrIf} $hasPerMachineInstallation == "1"
      ${OrIf} ${isForceRun}
      ${OrIf} ${isForAllUsers}
        Return
      ${EndIf}
      StrCpy $AuriNativeExisting "0"
      StrCpy $AuriNativePreviousVersion ""
      StrCpy $AuriNativePath $INSTDIR
      ${If} $perUserInstallationFolder != ""
        StrCpy $AuriNativeExisting "1"
        StrCpy $AuriNativePath $perUserInstallationFolder
        ReadRegStr $AuriNativePreviousVersion HKCU "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
        !ifdef UNINSTALL_REGISTRY_KEY_2
          ${If} $AuriNativePreviousVersion == ""
            ReadRegStr $AuriNativePreviousVersion HKCU "${UNINSTALL_REGISTRY_KEY_2}" DisplayVersion
          ${EndIf}
        !endif
        !insertmacro setLinkVars
        ${IfNot} ${FileExists} "$oldDesktopLink"
        ${AndIfNot} ${FileExists} "$newDesktopLink"
          StrCpy $AuriDesktopChoice "${BST_UNCHECKED}"
        ${EndIf}
      ${EndIf}
      ${If} ${isNoDesktopShortcut}
        StrCpy $AuriDesktopChoice "${BST_UNCHECKED}"
      ${EndIf}
      ClearErrors
      AuriInstallerUI::Start /NOUNLOAD "$AuriNativePath" "$AuriNativePreviousVersion" "${VERSION}" "$AuriNativeExisting" "$AuriDesktopChoice" "$LANGUAGE" "$(AuriNativeFailure)"
      Pop $0
      ${If} $0 != "ok"
        MessageBox MB_OK|MB_ICONSTOP "$(AuriNativeUnavailable)"
        SetErrorLevel 2
        Quit
      ${EndIf}

      auri_native_select:
        AuriInstallerUI::Select /NOUNLOAD
        Pop $0
        ${If} $0 != "ok"
          SetErrorLevel 1
          Quit
        ${EndIf}
        Pop $AuriDesktopChoice
        Pop $0
        ${If} $AuriNativeExisting == "1"
          StrCpy $0 $AuriNativePath
        ${Else}
          Call AuriValidateInstallationDirectory
          ${If} ${Errors}
            AuriInstallerUI::Fail /NOUNLOAD "$(AuriInvalidPath)" "0"
            Pop $0
            Goto auri_native_retry
          ${EndIf}
          AuriInstallerUI::CheckFolder /NOUNLOAD "$0"
          Pop $1
          ${If} $1 != "ok"
            AuriInstallerUI::Fail /NOUNLOAD "$(AuriNativeFolderAccess)" "0"
            Pop $0
            Goto auri_native_retry
          ${EndIf}
        ${EndIf}
        StrCpy $INSTDIR $0
        AuriInstallerUI::CheckRunning /NOUNLOAD "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        Pop $0
        ${If} $0 == "busy"
          AuriInstallerUI::Fail /NOUNLOAD "$(AuriNativeRunning)" "1"
          Pop $0
          Goto auri_native_retry
        ${ElseIf} $0 != "ok"
          AuriInstallerUI::Fail /NOUNLOAD "$(AuriNativeCheck)" "1"
          Pop $0
          Goto auri_native_retry
        ${EndIf}
        AuriInstallerUI::Begin /NOUNLOAD
        Pop $0
        ${If} $0 != "ok"
          SetErrorLevel 1
          Quit
        ${EndIf}
        StrCpy $AuriNativeManual "1"
        ; .onInit runs before NSIS chooses the page loop or silent engine path.
        ; Keep its pages out of the manual flow while our window is running.
        SetSilent silent
        Return
      auri_native_retry:
        ${If} $0 == "ok"
          Goto auri_native_select
        ${EndIf}
        SetErrorLevel 2
        Quit
    FunctionEnd

    Function .onInstSuccess
      ${If} $AuriNativeManual != "1"
        Return
      ${EndIf}
      IfFileExists "$appExe" 0 auri_native_missing
      IfFileExists "$INSTDIR\${UNINSTALL_FILENAME}" 0 auri_native_missing
      IfFileExists "$INSTDIR\resources\native-host\AuriNativeHost.exe" 0 auri_native_missing
      IfFileExists "$INSTDIR\resources\native-host\app.auri.native_host.json" 0 auri_native_missing
      ReadRegStr $0 HKCU "Software\Google\Chrome\NativeMessagingHosts\app.auri.native_host" ""
      StrCmp $0 "$INSTDIR\resources\native-host\app.auri.native_host.json" 0 auri_native_missing
      ReadRegStr $0 HKCU "Software\Microsoft\Edge\NativeMessagingHosts\app.auri.native_host" ""
      StrCmp $0 "$INSTDIR\resources\native-host\app.auri.native_host.json" 0 auri_native_missing
      ReadRegStr $0 HKCU "Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\app.auri.native_host" ""
      StrCmp $0 "$INSTDIR\resources\native-host\app.auri.native_host.json" 0 auri_native_missing
      AuriInstallerUI::Finish /NOUNLOAD
      Pop $1
      ${If} $1 == "open"
        Call StartApp
      ${ElseIf} $1 != "close"
        SetErrorLevel 2
      ${EndIf}
      AuriInstallerUI::Stop
      Pop $0
      Return
      auri_native_missing:
        AuriInstallerUI::Fail /NOUNLOAD "$(AuriNativeMissing)" "0"
        Pop $0
        AuriInstallerUI::Wait /NOUNLOAD
        Pop $0
        SetErrorLevel 2
    FunctionEnd

    Function .onInstFailed
      ${If} $AuriNativeManual == "1"
        AuriInstallerUI::Fail /NOUNLOAD "$(AuriNativeFailure)" "0"
        Pop $0
        AuriInstallerUI::Wait /NOUNLOAD
        Pop $0
      ${EndIf}
    FunctionEnd
  !macroend
!endif
