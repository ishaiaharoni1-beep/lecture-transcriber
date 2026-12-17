Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = scriptDir

extraArg = " -OpenDashboard"
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "--silent" Then
    extraArg = ""
  End If
End If

shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & scriptDir & "\tray.ps1""" & extraArg, 0, False
