# Re-dress the trees of a level that is already built (build_green.py's leaf_materials), without the full rebuild.
$unreal = Split-Path -Parent $MyInvocation.MyCommand.Path
$ed = Get-Process UnrealEditor -ErrorAction SilentlyContinue
if ($ed) { $null = $ed.CloseMainWindow(); $w = 0; while (-not $ed.HasExited -and $w -lt 60) { Start-Sleep 2; $w += 2; $ed.Refresh() }; if (-not $ed.HasExited) { Stop-Process -Id $ed.Id -Force } }
python -I (Join-Path $unreal 'create_project.py') | Select-String 'MISSING'
$bat = Join-Path $unreal 'NunheadGTA\OpenAndBuild.bat'
$editor = (Get-Content $bat | Select-String '^set EDITOR=(.*)$').Matches[0].Groups[1].Value
$env:ONLY = 'leaves'
$p = Start-Process -FilePath $editor -ArgumentList "`"$(Join-Path $unreal 'NunheadGTA\NunheadGTA.uproject')`"", "-ExecutePythonScript=`"$(Join-Path $unreal 'NunheadGTA\build_green.py')`"" -PassThru
$p.WaitForExit(900000) | Out-Null; if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force; 'editor did not close by itself' }
Remove-Item Env:ONLY
Select-String -Path (Join-Path $unreal 'NunheadGTA\Saved\Logs\NunheadGTA.log') -Pattern 'LogPython: (Error|leaves)|Traceback|Failed to compile Material' | ForEach-Object { $_.Line.Substring(0, [Math]::Min(220, $_.Line.Length)) }
