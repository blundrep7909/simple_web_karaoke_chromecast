Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run "node """ & dir & "\server.js""", 0, False
WScript.Sleep 2000
CreateObject("WScript.Shell").Run """C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"" http://localhost:3000", 1, False
