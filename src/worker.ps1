# Long-running helper. Reads one JSON request per line, writes one JSON reply per line.
$ErrorActionPreference = 'Stop'
$refs = 'System.Drawing','System.Windows.Forms','System.Web.Extensions','UIAutomationClient','UIAutomationTypes','WindowsBase'
$refs | ForEach-Object { Add-Type -AssemblyName $_ }
Add-Type -ReferencedAssemblies $refs -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Worker.cs')))
[Deskhand.Worker]::Run()
