Unicode true
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 16
CRCCheck force
ManifestDPIAware true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "release.nsh"
!addplugindir /x86-unicode "${plugins}"
; From 0.63.0 everything is Maxwell's own: Programs\Maxwell, Maxwell.exe, the
; uninstall key, the app ID and Maxwell.lnk. Before, Setup installed Gambit.exe
; in Programs\Gambit (named Gambit, then Nyquest Maxwell from 0.48.0). Setup
; moves such an install here, with a backup, and replaces its shortcuts.
!define key "Software\Microsoft\Windows\CurrentVersion\Uninstall\Maxwell"
!define appid "Maxwell.Desktop"
!define app "$INSTDIR\app\Maxwell.exe"
!define link "Maxwell.lnk"
!define oldkey "Software\Microsoft\Windows\CurrentVersion\Uninstall\local.gambit.workspace"
!define olddir "$LOCALAPPDATA\Programs\Gambit"
!define oldapp "$LOCALAPPDATA\Programs\Gambit\app\Gambit.exe"
!define oldlink "Nyquest Maxwell.lnk"
Name "Maxwell ${version}"
OutFile "${output}"
InstallDir "$LOCALAPPDATA\Programs\Maxwell"
BrandingText "Maxwell for Windows"
VIProductVersion "${version}.0"
VIAddVersionKey /LANG=1033 "ProductName" "Maxwell"
VIAddVersionKey /LANG=1033 "ProductVersion" "${version}"
VIAddVersionKey /LANG=1033 "FileDescription" "Maxwell Setup for Windows x64"
VIAddVersionKey /LANG=1033 "FileVersion" "${version}"
VIAddVersionKey /LANG=1033 "CompanyName" "Michael Simpson"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Copyright 2026 Michael Simpson"
!define MUI_ICON "${payload}\Maxwell.ico"
!define MUI_UNICON "${payload}\Maxwell.ico"
!define MUI_WELCOMEPAGE_TITLE "Install or update Maxwell ${version}"
!define MUI_WELCOMEPAGE_TEXT "Close Maxwell first. Setup backs up the previous app before updating and keeps your chats, settings and projects. The integrated terminal is included.$\r$\n$\r$\nPrivacy: Maxwell sends no telemetry. It asks GitHub whether a newer release exists when it starts (turn this off in Settings > Updates) and otherwise connects only to the assistants and services you choose.$\r$\n$\r$\n${extra}Choose Install to continue."
!define MUI_WELCOMEPAGE_TITLE_3LINES
; Maxwell's "Update now" runs Setup with /UPDATE: no Welcome or Finish page,
; only the progress page, which closes by itself. Maxwell reopens afterwards.
!define MUI_PAGE_CUSTOMFUNCTION_PRE skipForUpdate
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_PAGE_CUSTOMFUNCTION_PRE skipForUpdate
!define MUI_FINISHPAGE_RUN "${app}"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!define MUI_FINISHPAGE_RUN_TEXT "Open Maxwell"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Var quick
Function skipForUpdate
  ${If} $quick == 1
    Abort
  ${EndIf}
FunctionEnd

Function .onInit
  SetShellVarContext current
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Maxwell"
  StrCpy $quick 0
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $R1
  ${IfNot} ${Errors}
    StrCpy $quick 1
  ${EndIf}
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Maxwell requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

!macro cleanFiles
  SetOutPath "$TEMP"
  !include "installed-files.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
!macroend


!macro hashOf file
  Push "SHA2-256"
  Push "${file}"
  StdUtils::HashFile /NOUNLOAD
  Pop $1
!macroend

Var previous
Var backup
Var moving
Var oldreg
Section "Maxwell"
  SetShellVarContext current
  StrCpy $previous ""
  StrCpy $moving 0
  StrCpy $oldreg "${key}"
  ClearErrors
  ReadRegStr $0 HKCU "${key}" "InstallLocation"
  IfErrors checkOld
  StrCmp $0 "$INSTDIR" 0 occupied
  IfFileExists "$INSTDIR\Uninstall.exe" 0 occupied
  !insertmacro hashOf "${app}"
  StrCpy $2 $1
  !insertmacro hashOf "$INSTDIR\app\resources\app.asar"
  StrCmp $2 "${targetExe}" 0 known
  StrCmp $1 "${targetAsar}" 0 known
  StrCpy $previous "${version}"
  Goto prepare
checkOld:
  ; Before 0.63.0 Setup installed Gambit.exe in Programs\Gambit. Recognise an
  ; unmodified install there, as before, and move it to Programs\Maxwell.
  ClearErrors
  ReadRegStr $0 HKCU "${oldkey}" "InstallLocation"
  IfErrors checkFresh
  StrCmp $0 "${olddir}" 0 occupied
  IfFileExists "${olddir}\Uninstall.exe" 0 occupied
  IfFileExists "$INSTDIR\*.*" occupied
  StrCpy $moving 1
  StrCpy $oldreg "${oldkey}"
  !insertmacro hashOf "${oldapp}"
  StrCpy $2 $1
  !insertmacro hashOf "${olddir}\app\resources\app.asar"
known:
  ; From 0.28.0, Setup records the hashes of the files it installed, so an
  ; unmodified install of any later version is recognised without a list.
  ClearErrors
  ReadRegStr $3 HKCU $oldreg "AppHash"
  ReadRegStr $4 HKCU $oldreg "AsarHash"
  ReadRegStr $5 HKCU $oldreg "DisplayVersion"
  IfErrors listed
  StrCmp $3 "" listed
  StrCmp $5 "" listed
  StrCmp $2 $3 0 listed
  StrCmp $1 $4 0 listed
  StrCpy $previous $5
  Goto prepare
listed:
  StrCmp $2 "648CDADAF8E89824DDEFD717DEF4BA57B4DFC9D84D90D7784BA44C8FE8EFD214" 0 version173
  StrCmp $1 "2B760C9D39F41DE164775591AC6F56E981F2019A3940486207DD6B5598FCA855" 0 occupied
  StrCpy $previous "0.17.2"
  Goto prepare
version173:
  StrCmp $2 "40021105042FAB4EE8121C70826E68BCF5D558238D25B9F21307F90D1C9A4D2E" 0 version174
  StrCpy $previous "0.17.3-staged"
  StrCmp $1 "173B976C73F4A78EEAB7EAB6CC116CB68C658D3A4073D1F6AB132522151C1CB2" prepare
  StrCmp $1 "D40C7CCA28DD676A4CDCD903FA77B228184D9D61407594E68708358679B64D69" 0 occupied
  StrCpy $previous "0.17.3"
  Goto prepare
version174:
  StrCmp $2 "2406BF8BF1DA30E239E3784C51091DBAC699E0EB97F4B779FD71DD966E7961C0" 0 version175
  StrCmp $1 "D9E278449AEF3348EFF517C01C86C55175EF6F9C878AE7F02E625B4FB8045DA1" 0 occupied
  StrCpy $previous "0.17.4"
  Goto prepare
version175:
  StrCmp $2 "D00762D3238D52C4E94B3F805DB84E749F06FE93A51873825C721F1992520474" 0 version176
  StrCmp $1 "FAE076393C6C567250E6D6F48C28572D4FC4E6492440BF462F8ADAC470EC9AA1" 0 occupied
  StrCpy $previous "0.17.5"
  Goto prepare
version176:
  StrCmp $2 "0AC410566FCA123C8036B0DA67D65A008B2367192225806795971EC71FBA20AC" 0 version180
  StrCmp $1 "445DFAC914EFD11EDA1C8AB8CD83159A5114DA63219E233FB6884F903CE52B48" 0 occupied
  StrCpy $previous "0.17.6"
  Goto prepare
version180:
  StrCmp $2 "8E9BF8A62356EA1BFEB774383011C0F78C453FAEBB6BCBCF19616144990399EB" 0 version181
  StrCmp $1 "D92C9A787FE2E6F6773044E21C5C790F4513D5CEC29774E93900B6A8485A3824" 0 occupied
  StrCpy $previous "0.18.0"
  Goto prepare
version181:
  StrCmp $2 "2751023669C5041C85585B7E12FC44CCA5BFCC3DE4D076C2731841689A58EE09" 0 version190
  StrCmp $1 "9A9544265DB9848FF491FC81DC2C39CCB018CDB97806977A6114F470EC2CCF1C" 0 occupied
  StrCpy $previous "0.18.1"
  Goto prepare
version190:
  StrCmp $2 "ECE1FA2F27C24135A8A8C4CD0CC9AAA69DAB2D87CB0352EB59F3B1DBDDB2B640" 0 version191
  StrCmp $1 "79DAA85C384A9ECD273B938E96F198BD0211A25D51A8202F647C6D16CC985587" 0 occupied
  StrCpy $previous "0.19.0"
  Goto prepare
version191:
  StrCmp $2 "D04D422390F6C86FC0151B214C0B2C5060723724130C986A525459DFAB72820C" 0 version200
  StrCmp $1 "EF65A40C31FAD90A6E7588C7C6714B89B57F309A9B0DA1A2FBE615FAF03ECFB4" 0 occupied
  StrCpy $previous "0.19.1"
  Goto prepare
version200:
  StrCmp $2 "6699208137B020FDF59EFB754F599FD8CF39590997BD30A5ED80E64EBD2D45D2" 0 version201
  StrCmp $1 "72988F11D18C56A988DA6A067126F61595D27E594F14C89431CC3D5B6F308703" 0 occupied
  StrCpy $previous "0.20.0"
  Goto prepare
version201:
  StrCmp $2 "940FA1ECD4719DC5040B419A5C9D29745BBC0CA6951D49E1329979691951B9CF" 0 version202
  StrCmp $1 "D525B234D75FB2C0A92698E286678ADF2136DD480C09EF876AE890AE6E26542C" 0 occupied
  StrCpy $previous "0.20.1"
  Goto prepare
version202:
  StrCmp $2 "BE7205CFD577E156B0C0867D5FA09881B55187B7FD08F2D2BDCCC3AD983FD516" 0 version251
  StrCmp $1 "A23FFEBDCEDB34A2F41766D0FA5AD281EB71365F80C2A9F08F332F4838B94226" 0 occupied
  StrCpy $previous "0.20.2"
  Goto prepare
version251:
  StrCmp $2 "36A5DC642EE8A81C13974F4E4CE185655C4DB39D8A12B4F179C4F65AF2C867F6" 0 version252
  StrCmp $1 "4BE60E00035979B93D8E4AA4DED8AFD8320021C62F1B27FCAB75A05434530338" 0 occupied
  StrCpy $previous "0.25.1"
  Goto prepare
version252:
  StrCmp $2 "B9629091427EB44839F47F383CC5C7D388B92FFF9843BC72E25024C592E9335A" 0 version260
  StrCmp $1 "776D98CF3405038CDDCC03E699C1D4EC512BDF195ACBA395ADFBDE5EE686D5D5" 0 occupied
  StrCpy $previous "0.25.2"
  Goto prepare
version260:
  StrCmp $2 "A9362B37A0C33B86C176A48B5949FFE7A0C01E5D4ADC9A0086FDD7B3828EADAE" 0 version261
  StrCmp $1 "48A03BBDC38CB1FF52BD3A09A9F2184EF60DCB2B44D6538C864C868852EDECFF" 0 occupied
  StrCpy $previous "0.26.0"
  Goto prepare
version261:
  StrCmp $2 "40948C111B9367425A8710CE6F67842D22E8F8734884A22AB2438EB9F88273E8" 0 version270
  StrCmp $1 "3AFE4604AC9162A670394C5348A12399172833B86EC2D3C8B1C80FB846323574" 0 occupied
  StrCpy $previous "0.26.1"
  Goto prepare
version270:
  StrCmp $2 "769190CF69C18FB95D5940DD6EA77246A7E6131C973B94CC9AF8EE9D65A066CE" 0 occupied
  StrCmp $1 "20D077A4E2E9CB32116CB2FCAB1C056B83DA2E8619B61F6F875981198A9AA870" 0 occupied
  StrCpy $previous "0.27.0"
  Goto prepare
checkFresh:
  IfFileExists "$INSTDIR\*.*" occupied
  ClearErrors
  ReadRegStr $0 HKCU "${key}" "UninstallString"
  IfErrors 0 occupied
  ; Shortcuts without an installed Maxwell usually open a portable copy.
  IfFileExists "$DESKTOP\Gambit.lnk" askLinks
  IfFileExists "$SMPROGRAMS\Gambit.lnk" askLinks
  IfFileExists "$DESKTOP\${oldlink}" askLinks
  IfFileExists "$SMPROGRAMS\${oldlink}" askLinks
  IfFileExists "$DESKTOP\${link}" askLinks
  IfFileExists "$SMPROGRAMS\${link}" askLinks prepare
askLinks:
  MessageBox MB_YESNO|MB_ICONQUESTION "Maxwell shortcuts already exist on your desktop or Start menu, probably for a portable copy of Maxwell.$\r$\n$\r$\nReplace them with shortcuts to the installed Maxwell? Chats and settings are shared, and the portable copy is not changed." /SD IDNO IDYES prepare
  Goto occupied

prepare:
  nsProcess::_FindProcess "Gambit.exe"
  Pop $1
  StrCmp $1 0 running
  nsProcess::_FindProcess "Maxwell.exe"
  Pop $1
  StrCmp $1 0 running
  InitPluginsDir
  ClearErrors
  !include "payload.nsh"
  WriteUninstaller "$PLUGINSDIR\Uninstall.exe"
  SetOutPath "$TEMP"
  IfErrors blocked
  !insertmacro hashOf "$PLUGINSDIR\app\Maxwell.exe"
  StrCmp $1 "${targetExe}" 0 blocked
  !insertmacro hashOf "$PLUGINSDIR\app\resources\app.asar"
  StrCmp $1 "${targetAsar}" 0 blocked
  ClearErrors
  StrCmp $previous "" fresh
  StrCmp $moving 1 move upgrade

upgrade:
  CreateDirectory "$LOCALAPPDATA\Maxwell Backups"
  IfErrors blocked
  StrCpy $3 0
reserve:
  IntOp $3 $3 + 1
  StrCpy $backup "$LOCALAPPDATA\Maxwell Backups\$previous-$3"
  System::Call 'kernel32::CreateDirectoryW(w "$backup", p 0) i.r1 ?e'
  Pop $2
  StrCmp $1 0 0 reserved
  StrCmp $2 183 reserve blocked
reserved:
  DetailPrint "Backing up Maxwell in $backup"
  ClearErrors
  Rename "$INSTDIR\app" "$backup\app"
  IfErrors noBackup
  Rename "$INSTDIR\Uninstall.exe" "$backup\Uninstall.exe"
  IfErrors restoreApp
  Rename "$PLUGINSDIR\app" "$INSTDIR\app"
  IfErrors restoreBoth
  Rename "$PLUGINSDIR\Uninstall.exe" "$INSTDIR\Uninstall.exe"
  IfErrors retractApp
  WriteRegStr HKCU "${key}" "DisplayVersion" "${version}"
  WriteRegStr HKCU "${key}" "AppHash" "${targetExe}"
  WriteRegStr HKCU "${key}" "AsarHash" "${targetAsar}"
  IfErrors retractBoth
  WriteRegDWORD HKCU "${key}" "EstimatedSize" ${sizeKiB}
  WriteRegStr HKCU "${key}" "DisplayName" "Maxwell"
  ClearErrors
  Goto finished
retractBoth:
  Rename "$INSTDIR\Uninstall.exe" "$PLUGINSDIR\Uninstall.exe"
retractApp:
  Rename "$INSTDIR\app" "$PLUGINSDIR\app"
restoreBoth:
  Rename "$backup\Uninstall.exe" "$INSTDIR\Uninstall.exe"
restoreApp:
  Rename "$backup\app" "$INSTDIR\app"
noBackup:
  RMDir "$backup"
  MessageBox MB_OK|MB_ICONSTOP "Update failed. Close Maxwell and check free space. Keep any files in $backup for recovery." /SD IDOK
  SetErrorLevel 4
  Abort

move:
  ; Programs\Gambit to Programs\Maxwell. The old app goes to a backup first,
  ; and every failure puts it back, so the old install keeps working.
  CreateDirectory "$LOCALAPPDATA\Maxwell Backups"
  IfErrors blocked
  StrCpy $3 0
moveReserve:
  IntOp $3 $3 + 1
  StrCpy $backup "$LOCALAPPDATA\Maxwell Backups\$previous-$3"
  System::Call 'kernel32::CreateDirectoryW(w "$backup", p 0) i.r1 ?e'
  Pop $2
  StrCmp $1 0 0 moveReserved
  StrCmp $2 183 moveReserve blocked
moveReserved:
  DetailPrint "Moving Maxwell to $INSTDIR. The previous app is backed up in $backup"
  ClearErrors
  Rename "${olddir}\app" "$backup\app"
  IfErrors moveNoBackup
  Rename "${olddir}\Uninstall.exe" "$backup\Uninstall.exe"
  IfErrors moveRestoreApp
  CreateDirectory "$INSTDIR"
  IfErrors moveRestoreBoth
  Rename "$PLUGINSDIR\app" "$INSTDIR\app"
  IfErrors moveRestoreDir
  Rename "$PLUGINSDIR\Uninstall.exe" "$INSTDIR\Uninstall.exe"
  IfErrors moveRetractApp
  ClearErrors
  WriteRegStr HKCU "${key}" "DisplayName" "Maxwell"
  WriteRegStr HKCU "${key}" "DisplayVersion" "${version}"
  WriteRegStr HKCU "${key}" "Publisher" "Michael Simpson"
  WriteRegStr HKCU "${key}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${key}" "AppHash" "${targetExe}"
  WriteRegStr HKCU "${key}" "AsarHash" "${targetAsar}"
  WriteRegStr HKCU "${key}" "DisplayIcon" '"${app}",0'
  WriteRegStr HKCU "${key}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${key}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${key}" "NoModify" 1
  WriteRegDWORD HKCU "${key}" "NoRepair" 1
  WriteRegDWORD HKCU "${key}" "EstimatedSize" ${sizeKiB}
  IfErrors moveRetractReg
  DeleteRegKey HKCU "${oldkey}"
  ; Optional tools from the ZIP (terminal runtime, Colab, media) move along.
  ClearErrors
  IfFileExists "${olddir}\tools\*.*" 0 +2
  Rename "${olddir}\tools" "$INSTDIR\tools"
  RMDir "${olddir}"
  ClearErrors
  System::Call 'ole32::CoInitialize(p 0) i.r6'
  Push "$SMPROGRAMS"
  Call MoveLinks
  Push "$DESKTOP"
  Call MoveLinks
  ${If} $6 = 0
  ${OrIf} $6 = 1
    System::Call 'ole32::CoUninitialize()'
  ${EndIf}
  ; An installed app always has a Start menu shortcut.
  IfFileExists "$SMPROGRAMS\${link}" moved
  CreateShortcut "$SMPROGRAMS\${link}" "${app}" "" "${app}" 0 SW_SHOWNORMAL "" "Maxwell"
  WinShell::SetLnkAUMI "$SMPROGRAMS\${link}" "${appid}"
moved:
  ClearErrors
  ; "Update now" in 0.62.0 and earlier reopens Programs\Gambit\app\Gambit.exe,
  ; which has just moved, so Setup opens Maxwell itself.
  ${If} $quick == 1
    Exec '"${app}" --gambit-update=0'
  ${EndIf}
  Goto finished
moveRetractReg:
  DeleteRegKey HKCU "${key}"
  Rename "$INSTDIR\Uninstall.exe" "$PLUGINSDIR\Uninstall.exe"
moveRetractApp:
  Rename "$INSTDIR\app" "$PLUGINSDIR\app"
moveRestoreDir:
  RMDir "$INSTDIR"
moveRestoreBoth:
  Rename "$backup\Uninstall.exe" "${olddir}\Uninstall.exe"
moveRestoreApp:
  Rename "$backup\app" "${olddir}\app"
moveNoBackup:
  RMDir "$backup"
  MessageBox MB_OK|MB_ICONSTOP "Update failed. Close Maxwell and check free space. Your previous Maxwell is unchanged in ${olddir}." /SD IDOK
  SetErrorLevel 4
  Abort

fresh:
  CreateDirectory "$INSTDIR"
  IfErrors blocked
  Rename "$PLUGINSDIR\app" "$INSTDIR\app"
  IfErrors emptyDir
  Rename "$PLUGINSDIR\Uninstall.exe" "$INSTDIR\Uninstall.exe"
  IfErrors undoFreshApp
  SetOutPath "$INSTDIR\app"
  ClearErrors
  WriteRegStr HKCU "${key}" "DisplayName" "Maxwell"
  WriteRegStr HKCU "${key}" "DisplayVersion" "${version}"
  WriteRegStr HKCU "${key}" "Publisher" "Michael Simpson"
  WriteRegStr HKCU "${key}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${key}" "AppHash" "${targetExe}"
  WriteRegStr HKCU "${key}" "AsarHash" "${targetAsar}"
  WriteRegStr HKCU "${key}" "DisplayIcon" '"${app}",0'
  WriteRegStr HKCU "${key}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${key}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${key}" "NoModify" 1
  WriteRegDWORD HKCU "${key}" "NoRepair" 1
  WriteRegDWORD HKCU "${key}" "EstimatedSize" ${sizeKiB}
  IfErrors cleanupReg
  CreateShortcut "$SMPROGRAMS\${link}" "${app}" "" "${app}" 0 SW_SHOWNORMAL "" "Maxwell"
  IfErrors cleanupReg
  WinShell::SetLnkAUMI "$SMPROGRAMS\${link}" "${appid}"
  ClearErrors
  CreateShortcut "$DESKTOP\${link}" "${app}" "" "$INSTDIR\app\marks\ink.ico" 0 SW_SHOWNORMAL "" "Maxwell"
  IfErrors cleanupStart
  WinShell::SetLnkAUMI "$DESKTOP\${link}" "${appid}"
  ; You chose to replace the shortcuts, so older Gambit and Nyquest Maxwell ones go too.
  Delete "$DESKTOP\Gambit.lnk"
  Delete "$SMPROGRAMS\Gambit.lnk"
  Delete "$DESKTOP\${oldlink}"
  Delete "$SMPROGRAMS\${oldlink}"
  Goto finished
cleanupStart:
  Delete "$SMPROGRAMS\${link}"
cleanupReg:
  DeleteRegKey HKCU "${key}"
  !insertmacro cleanFiles
  Goto blocked
undoFreshApp:
  Rename "$INSTDIR\app" "$PLUGINSDIR\app"
emptyDir:
  RMDir "$INSTDIR"
blocked:
  MessageBox MB_OK|MB_ICONSTOP "Windows could not install Maxwell. Check free space and write access to your Programs folder, desktop and Start menu." /SD IDOK
  SetErrorLevel 2
  Abort
running:
  MessageBox MB_OK|MB_ICONSTOP "Close Maxwell and run Setup again." /SD IDOK
  SetErrorLevel 5
  Abort
occupied:
  MessageBox MB_OK|MB_ICONSTOP "Setup found a different or modified installation. Only known local Maxwell builds can be updated. No files were changed." /SD IDOK
  SetErrorLevel 3
  Abort
finished:
  ; Only a successful /UPDATE closes by itself. Errors stay on screen.
  ${If} $quick == 1
    SetAutoClose true
  ${EndIf}
SectionEnd

Function un.onInit
  SetShellVarContext current
  ReadRegStr $0 HKCU "${key}" "InstallLocation"
  StrCmp $INSTDIR "$LOCALAPPDATA\Programs\Maxwell" 0 invalid
  StrCmp $0 "$INSTDIR" ok
invalid:
  MessageBox MB_OK|MB_ICONSTOP "Maxwell could not verify the installation folder. No files were removed." /SD IDOK
  Abort
ok:
FunctionEnd

; Pop a shortcut path; push its target, or "" if it cannot be read.
Function LinkTarget
  Exch $0
  Push $1
  Push $2
  Push $3
  Push $4
  StrCpy $4 ""
  IfFileExists "$0" 0 done
  System::Call 'ole32::CoCreateInstance(g "{00021401-0000-0000-C000-000000000046}", p 0, i 1, g "{000214F9-0000-0000-C000-000000000046}", *p .r1) i.r2'
  StrCmp $2 0 0 done
  System::Call '$1->0(g "{0000010b-0000-0000-C000-000000000046}", *p .r3) i.r2'
  StrCmp $2 0 0 closeLink
  System::Call '$3->5(w r0, i 0) i.r2'
  StrCmp $2 0 0 closeFile
  System::Call '$1->3(w .r4, i 1024, p 0, i 0) i.r2'
  StrCmp $2 0 closeFile
  StrCpy $4 ""
closeFile:
  System::Call '$3->2()'
closeLink:
  System::Call '$1->2()'
done:
  StrCpy $0 $4
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Exch $0
FunctionEnd

; Pop a folder (desktop or Start menu). Gambit, Nyquest Maxwell and Maxwell
; shortcuts there that open the old Programs\Gambit copy are replaced by one
; Maxwell shortcut to this copy. Shortcuts to anything else stay.
Function MoveLinks
  Exch $5
  Push $6
  Push $8
  Push $9
  StrCpy $8 0
  StrCpy $6 "$5\Gambit.lnk"
  Call MoveOne
  StrCpy $6 "$5\${oldlink}"
  Call MoveOne
  StrCpy $6 "$5\${link}"
  Call MoveOne
  StrCmp $8 0 done
  IfFileExists "$5\${link}" done
  ClearErrors
  CreateShortcut "$5\${link}" "${app}" "" "${app}" 0 SW_SHOWNORMAL "" "Maxwell"
  IfErrors done
  WinShell::SetLnkAUMI "$5\${link}" "${appid}"
done:
  ClearErrors
  Pop $9
  Pop $8
  Pop $6
  Pop $5
FunctionEnd

; MoveLinks helper: deletes $6 when it opens the old copy, and notes it in $8.
Function MoveOne
  Push $6
  Call LinkTarget
  Pop $9
  StrCmp $9 "${oldapp}" 0 done
  Delete "$6"
  StrCpy $8 1
done:
FunctionEnd

; Only remove shortcuts that still point to this copy of Maxwell.
Function un.RemoveLink
  Pop $0
  IfFileExists "$0" 0 done
  System::Call 'ole32::CoCreateInstance(g "{00021401-0000-0000-C000-000000000046}", p 0, i 1, g "{000214F9-0000-0000-C000-000000000046}", *p .r1) i.r2'
  StrCmp $2 0 0 done
  System::Call '$1->0(g "{0000010b-0000-0000-C000-000000000046}", *p .r3) i.r2'
  StrCmp $2 0 0 closeLink
  System::Call '$3->5(w r0, i 0) i.r2'
  StrCmp $2 0 0 closeFile
  System::Call '$1->3(w .r4, i 1024, p 0, i 0) i.r2'
  StrCmp $2 0 0 closeFile
  StrCmp $4 "${app}" 0 closeFile
  Delete "$0"
closeFile:
  System::Call '$3->2()'
closeLink:
  System::Call '$1->2()'
done:
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  SetOutPath "$TEMP"
  ClearErrors
  Delete "${app}"
  IfErrors inUse
  System::Call 'ole32::CoInitialize(p 0) i.r5'
  Push "$DESKTOP\${link}"
  Call un.RemoveLink
  Push "$SMPROGRAMS\${link}"
  Call un.RemoveLink
  Push "$DESKTOP\Gambit.lnk"
  Call un.RemoveLink
  Push "$SMPROGRAMS\Gambit.lnk"
  Call un.RemoveLink
  Push "$DESKTOP\${oldlink}"
  Call un.RemoveLink
  Push "$SMPROGRAMS\${oldlink}"
  Call un.RemoveLink
  StrCmp $5 0 uninit
  StrCmp $5 1 uninit unreg
uninit:
  System::Call 'ole32::CoUninitialize()'
unreg:
  !insertmacro cleanFiles
  DeleteRegKey HKCU "${key}"
  Goto done
inUse:
  MessageBox MB_OK|MB_ICONSTOP "Close Maxwell and try uninstalling again." /SD IDOK
  SetErrorLevel 2
  Abort
done:
SectionEnd
