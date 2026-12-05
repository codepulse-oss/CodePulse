!macro customUnInstall
  IfSilent +7
    MessageBox MB_YESNO|MB_ICONQUESTION "Do you want to remove all local CodePulse user data (databases, cached repositories, saved reports, and settings in $APPDATA\CodePulse)? Click No to keep your data for future installations." IDNO skip_userdata_cleanup
      RMDir /r "$APPDATA\CodePulse"
      RMDir /r "$LOCALAPPDATA\codepulse-updater"
    skip_userdata_cleanup:
!macroend
