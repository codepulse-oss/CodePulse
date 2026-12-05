!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifdef BUILD_UNINSTALLER
  Var UserDataDialog
  Var UserDataCheckbox
  Var DeleteUserData

  !macro customUnWelcomePage
    !insertmacro MUI_UNPAGE_WELCOME
    UninstPage custom un.UserDataOptionsPage un.UserDataOptionsLeave
  !macroend

  !macro customHeader
    Function un.UserDataOptionsPage
      !insertmacro MUI_HEADER_TEXT "Local User Data" "Choose how to handle your local CodePulse data"
      nsDialogs::Create 1018
      Pop $UserDataDialog
      ${If} $UserDataDialog == error
        Abort
      ${EndIf}

      ${NSD_CreateLabel} 0 0 100% 24u "By default, CodePulse preserves your local workspace state so future installations keep your configuration."
      Pop $0

      ${NSD_CreateCheckbox} 0 32u 100% 28u "Also remove all local CodePulse user data (SQLite databases, encrypted API/GitHub vault, cloned repository cache, saved reports, and settings)"
      Pop $UserDataCheckbox
      ${If} $DeleteUserData == ${BST_CHECKED}
        ${NSD_Check} $UserDataCheckbox
      ${EndIf}

      ${NSD_CreateLabel} 12u 68u 92% 36u "Folders removed if checked:$\r$\n%APPDATA%\CodePulse$\r$\n%USERPROFILE%\.codepulse"
      Pop $0

      nsDialogs::Show
    FunctionEnd

    Function un.UserDataOptionsLeave
      ${NSD_GetState} $UserDataCheckbox $DeleteUserData
    FunctionEnd
  !macroend
!endif

!macro customUnInstall
  IfSilent done_userdata_cleanup
  ${If} $DeleteUserData == ${BST_CHECKED}
    SetShellVarContext current
    RMDir /r "$APPDATA\CodePulse"
    RMDir /r "$APPDATA\codepulse"
    RMDir /r "$LOCALAPPDATA\codepulse-updater"
    RMDir /r "$LOCALAPPDATA\CodePulse"
    RMDir /r "$PROFILE\.codepulse"
  ${EndIf}
  done_userdata_cleanup:
!macroend
