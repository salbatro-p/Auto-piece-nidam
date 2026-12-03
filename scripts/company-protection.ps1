[CmdletBinding(SupportsShouldProcess)]
param(
  [Parameter(Mandatory)][ValidateSet('Configure','Run','Check','Status','Plan','Schedule','Unschedule','ClearLock')][string]$Action,
  [Parameter(Mandatory)][string]$Directory,
  [string]$ArchiveDirectory,[string]$Certificate,[string]$PostgresBin,[string]$OpenSsl,
  [ValidateRange(5,1440)][int]$IntervalMinutes=15,
  [ValidateRange(10,10080)][int]$StaleMinutes=40,
  [ValidateSet('ar','fr','en')][string]$Language='fr'
)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
$root=Split-Path $PSScriptRoot
$worker=Join-Path $PSScriptRoot 'company-protection.ts'
$node=(Get-Command node -ErrorAction Stop).Source
$company=[IO.Path]::GetFullPath($Directory)
if($company -match '["\r\n]' -or $company.StartsWith('\\') -or $company -eq [IO.Path]::GetPathRoot($company)){throw 'Choose an explicit local company directory'}
if($Action -eq 'Configure') {
  if(-not $ArchiveDirectory -or -not $Certificate -or -not $PostgresBin -or -not $OpenSsl){throw 'Configure requires ArchiveDirectory, Certificate, PostgresBin and OpenSsl'}
  if($PSCmdlet.ShouldProcess($company,'Create private backup policy without registering a task')) {
    # Capture only the exit code; preserve the JSON output as output, not as an exit value.
    Push-Location $root
    try { & $node --import=tsx $worker configure $company $ArchiveDirectory $Certificate $PostgresBin $OpenSsl $IntervalMinutes $StaleMinutes $Language (Join-Path $PSHOME 'pwsh.exe'); exit $LASTEXITCODE }
    finally { Pop-Location }
  }
  return
}
if($Action -in @('Run','Check','Status','ClearLock')) {
  $verb=if($Action -eq 'ClearLock'){'clear-lock'}else{$Action.ToLowerInvariant()}
  if($Action -ne 'Status' -and -not $PSCmdlet.ShouldProcess($company,$Action)){return}
  Push-Location $root
  try { & $node --import=tsx $worker $verb $company; exit $LASTEXITCODE }
  finally { Pop-Location }
}
$policyPath=Join-Path $company 'protection/policy.json'
$policy=Get-Content -LiteralPath $policyPath -Raw | ConvertFrom-Json
if($policy.version -ne 1 -or [IO.Path]::GetFullPath($policy.companyDirectory) -ne $company -or $policy.intervalMinutes -lt 5 -or $policy.intervalMinutes -gt 1440){throw 'Invalid protection policy'}
$identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$fingerprint=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($company.ToLowerInvariant()))).Substring(0,16)
$plans=@(
  @{name="AutoParts-Backup-$fingerprint";verb='run';minutes=[int]$policy.intervalMinutes},
  @{name="AutoParts-Check-$fingerprint";verb='check';minutes=5}
)
foreach($plan in $plans){$plan.arguments='--import=tsx "'+$worker+'" '+$plan.verb+' "'+$company+'"'}
if($Action -eq 'Plan') {
  @{scheduled=$false;account=$identity;logon='Interactive';node=$node;workingDirectory=$root;tasks=$plans} | ConvertTo-Json -Depth 5
  return
}
foreach($plan in $plans) {
  $existing=Get-ScheduledTask -TaskPath '\' -TaskName $plan.name -ErrorAction SilentlyContinue
  if($existing) {
    if($existing.Actions.Count -ne 1 -or $existing.Actions[0].Execute -ne $node -or $existing.Actions[0].Arguments -ne $plan.arguments -or $existing.Actions[0].WorkingDirectory -ne $root -or $existing.Principal.UserId -ne $identity){throw 'An existing task differs from this policy. It was not modified.'}
  }
}
if($Action -eq 'Unschedule') {
  foreach($plan in $plans) {
    if((Get-ScheduledTask -TaskPath '\' -TaskName $plan.name -ErrorAction SilentlyContinue) -and $PSCmdlet.ShouldProcess($plan.name,'Remove only this matching backup task')) {
      Unregister-ScheduledTask -TaskPath '\' -TaskName $plan.name -Confirm:$false
      Write-Output "Removed $($plan.name)"
    }
  }
  return
}
if($Action -eq 'Schedule' -and $PSCmdlet.ShouldProcess($company,'Register backup and check tasks for this logged-in Windows account')) {
  $created=@()
  try {
    foreach($plan in $plans) {
      if(Get-ScheduledTask -TaskPath '\' -TaskName $plan.name -ErrorAction SilentlyContinue){continue}
      $taskAction=New-ScheduledTaskAction -Execute $node -Argument $plan.arguments -WorkingDirectory $root
      $startOffset=if($plan.verb -eq 'run'){1}else{3}
      $trigger=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes($startOffset) -RepetitionInterval (New-TimeSpan -Minutes $plan.minutes)
      $principal=New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
      $settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
      Register-ScheduledTask -TaskPath '\' -TaskName $plan.name -Action $taskAction -Trigger $trigger -Principal $principal -Settings $settings -Description 'AutoParts encrypted backup or stock check for the signed-in operator.' | Out-Null
      $created+=$plan.name
    }
  } catch {
    foreach($name in $created){Unregister-ScheduledTask -TaskPath '\' -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue}
    throw 'Scheduling failed. Tasks created by this attempt were rolled back. Existing tasks and archives were retained.'
  }
  Write-Output 'Backup and check tasks registered for the current logged-in account. No password was stored.'
}
