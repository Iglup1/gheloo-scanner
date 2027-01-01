' Starts the Gheloo Scanner GUI without a console window (double-click this file).
' In the packaged version everything else lives in the "bestanden" folder next to this file;
' in the source folder it all sits right here. run-gui.cmd restarts the scanner automatically
' if it ever crashes; output goes to gui.log.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
If fso.FileExists(dir & "\bestanden\run-gui.cmd") Then dir = dir & "\bestanden"
If Not fso.FileExists(dir & "\run-gui.cmd") Then
  MsgBox "run-gui.cmd niet gevonden in " & dir & vbCrLf & "Is de map 'bestanden' verplaatst of hernoemd?", vbExclamation, "Gheloo Scanner"
  WScript.Quit 1
End If
sh.CurrentDirectory = dir
' Full paths (not "run-gui.cmd" from the current folder): some Windows setups don't search
' the current folder for commands.
q = Chr(34)
sh.Run "cmd /c " & q & q & dir & "\run-gui.cmd" & q & " >> " & q & dir & "\gui.log" & q & " 2>&1" & q, 0, False
