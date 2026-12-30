; Un programme qui s'est figé peut laisser platine.exe verrouillé alors que plus rien ne tourne.
; Jusqu'au redémarrage de Windows, l'installateur ne peut alors ni le remplacer ni l'effacer.
; Il peut encore le déplacer : c'est ce que fait cette macro, après avoir fermé l'app si elle est ouverte.
!macro LIBERER_PLATINE
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  Delete "$TEMP\platine-*.old" ; restes des fois précédentes
  ${If} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    ClearErrors
    FileOpen $0 "$INSTDIR\${MAINBINARYNAME}.exe" a
    ${If} ${Errors}
      System::Call 'kernel32::GetTickCount() i .r0'
      Rename "$INSTDIR\${MAINBINARYNAME}.exe" "$TEMP\platine-$0.old"
    ${Else}
      FileClose $0
    ${EndIf}
  ${EndIf}
  ClearErrors
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro LIBERER_PLATINE
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro LIBERER_PLATINE
!macroend
