[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidateSet('Export','Import')][string]$Action,
  [Parameter(Mandatory)][string]$Directory,
  [Parameter(Mandatory)][string]$Payload
)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath($Directory)
$file=[IO.Path]::GetFullPath($Payload)
$names=@('android-ca-passphrase.dpapi','android-signing-passphrase.dpapi')
# The payload is private staging inside the encrypted company backup, never console output.
if($Action -eq 'Export'){
  if(Test-Path -LiteralPath $file){throw 'Recovery payload already exists'}
  $values=@{version=1}
  foreach($name in $names){
    $secure=([IO.File]::ReadAllText((Join-Path $root $name))).Trim() | ConvertTo-SecureString
    $pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try{$values[$name]=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)}
    finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)}
  }
  [IO.File]::WriteAllText($file,($values | ConvertTo-Json -Compress))
}else{
  $values=Get-Content -Raw -LiteralPath $file | ConvertFrom-Json -AsHashtable
  if($values.version -ne 1 -or $values.Count -ne 3){throw 'Invalid Android recovery payload'}
  foreach($name in $names){
    if($values[$name] -isnot [string] -or $values[$name].Length -lt 32 -or $values[$name].Length -gt 1000){throw 'Invalid Android recovery payload'}
    if(Test-Path -LiteralPath (Join-Path $root $name)){throw 'Android recovery must not overwrite an existing secret'}
  }
  foreach($name in $names){
    $secure=ConvertTo-SecureString -String $values[$name] -AsPlainText -Force
    $protected=$secure | ConvertFrom-SecureString
    [IO.File]::WriteAllText((Join-Path $root $name),$protected)
  }
}
