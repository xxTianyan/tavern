' Starts start.bat without a console window. Used by the logon task that setup.ps1 creates.
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run "cmd /c """ & dir & "\start.bat""", 0, False
