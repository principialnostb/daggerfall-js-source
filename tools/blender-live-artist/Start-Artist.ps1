param([string]$Source, [string]$Script)
$ErrorActionPreference = "Stop"
$python = if ($env:DFO_ARTIST_PYTHON) { $env:DFO_ARTIST_PYTHON } else {
    Join-Path $env:ProgramFiles 'Blender Foundation/Blender 5.2/5.2/python/bin/python.exe'
}
$artistArgs = @()
if ($Source) { $artistArgs += (Resolve-Path -LiteralPath $Source).Path }
if ($Script) { $artistArgs += @('--script', (Resolve-Path -LiteralPath $Script).Path) }
& $python (Join-Path $PSScriptRoot 'session.py') @artistArgs
exit $LASTEXITCODE
