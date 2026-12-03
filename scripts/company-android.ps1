[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidateSet('Prepare','Start','Stop','Status')][string]$Action,
  [Parameter(Mandatory)][string]$Directory,
  [string]$Address,
  [ValidateRange(1024,65535)][int]$Port=4288,
  [string]$OpenSsl,
  [string]$Jdk='C:/Program Files/Java/jdk-17'
)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
$root=[IO.Path]::GetFullPath($Directory)
$source=Split-Path $PSScriptRoot -Parent
$gateway=Join-Path $PSScriptRoot 'company-lan.mjs'
$configuration=Join-Path $root 'android.json'
$state=Join-Path $root 'android-service.json'
if(!(Test-Path -LiteralPath (Join-Path $root 'installation.json'))){throw 'An existing private company installation is required'}
function Private-Address([string]$value){
  $ip=$null
  if(![Net.IPAddress]::TryParse($value,[ref]$ip) -or $ip.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork){return $false}
  $bytes=$ip.GetAddressBytes()
  return ($bytes[0] -eq 10 -or ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) -or ($bytes[0] -eq 192 -and $bytes[1] -eq 168))
}
function Select-Address {
  if($Address){if(!(Private-Address $Address)){throw 'Use a private IPv4 address'};return $Address}
  $candidates=@(Get-NetIPConfiguration | Where-Object {$_.IPv4DefaultGateway} | ForEach-Object {$_.IPv4Address.IPAddress} | Where-Object {Private-Address $_})
  if($candidates.Count -ne 1){throw 'Select the shop network address with -Address'}
  return $candidates[0]
}
function Confirm-Exit([string]$name){if($LASTEXITCODE -ne 0){throw "$name failed; no secrets are printed"}}
function Save-Secret([string]$name,[string]$value){
  $secure=ConvertTo-SecureString -String $value -AsPlainText -Force
  [IO.File]::WriteAllText((Join-Path $root $name),($secure | ConvertFrom-SecureString))
}
function Read-Secret([string]$name){
  $secure=([IO.File]::ReadAllText((Join-Path $root $name))).Trim() | ConvertTo-SecureString
  $pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try{return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)}finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)}
}
function Owned-Process {
  if(!(Test-Path -LiteralPath $state)){return $null}
  $record=Get-Content -Raw -LiteralPath $state | ConvertFrom-Json
  $process=Get-Process -Id $record.pid -ErrorAction SilentlyContinue
  if(!$process -or $process.StartTime.ToUniversalTime().Ticks -ne [long]$record.started){return $null}
  $command=(Get-CimInstance Win32_Process -Filter "ProcessId=$($record.pid)").CommandLine
  if(!$command -or !$command.Contains($gateway) -or !$command.Contains($root)){throw 'Gateway process ownership cannot be verified'}
  return $process
}
if($Action -eq 'Prepare'){
  if(Owned-Process){throw 'Stop the Android gateway before changing its certificate'}
  $selected=Select-Address
  if(!$OpenSsl){$OpenSsl=Join-Path (Split-Path (Split-Path (Get-Command git).Source)) 'usr/bin/openssl.exe'}
  if(!(Get-NetIPAddress -AddressFamily IPv4 | Where-Object IPAddress -eq $selected)){throw 'The selected shop address is not assigned to this computer'}
  if(!(Test-Path -LiteralPath $OpenSsl)){throw 'Supply OpenSSL with -OpenSsl'}
  foreach($prefix in 'android-ca','android-signing'){
    $key=if($prefix -eq 'android-ca'){'android-ca.key'}else{'android-release.p12'}
    $pass="$prefix-passphrase.dpapi"
    if((Test-Path -LiteralPath (Join-Path $root $key)) -and !(Test-Path -LiteralPath (Join-Path $root $pass))){throw 'Restore the existing key password before continuing'}
    if(!(Test-Path -LiteralPath (Join-Path $root $pass))){Save-Secret $pass ([Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(40)))}
  }
  try{
    $env:AUTOPARTS_KEY_PASSWORD=Read-Secret 'android-ca-passphrase.dpapi'
    if(!(Test-Path -LiteralPath (Join-Path $root 'android-ca.key'))){
      if(Test-Path -LiteralPath (Join-Path $root 'android-ca.crt')){throw 'Restore the existing private CA key; do not replace its public certificate'}
      & $OpenSsl req -x509 -newkey rsa:3072 -days 3650 -subj '/CN=AutoParts private Android CA' -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' -addext 'keyUsage=critical,keyCertSign,cRLSign' -keyout (Join-Path $root 'android-ca.key') -out (Join-Path $root 'android-ca.crt') -passout env:AUTOPARTS_KEY_PASSWORD *> (Join-Path $root 'android-ca-setup.log')
      Confirm-Exit 'Create private company CA'
    }
    $current=Join-Path $root 'gateway.crt'
    $renew=$true
    if(Test-Path -LiteralPath $current){
      & $OpenSsl x509 -in $current -noout -checkip $selected *> $null
      if($LASTEXITCODE -eq 0){& $OpenSsl x509 -in $current -noout -checkend 86400 *> $null;$renew=$LASTEXITCODE -ne 0}
    }
    if($renew){
      $tag=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      $prefix=Join-Path $root "gateway-$tag"
      [IO.File]::WriteAllText("$prefix.ext","basicConstraints=critical,CA:FALSE`nkeyUsage=critical,digitalSignature,keyEncipherment`nextendedKeyUsage=serverAuth`nsubjectAltName=IP:$selected,IP:127.0.0.1,IP:10.0.2.2`n")
      & $OpenSsl req -new -newkey rsa:3072 -nodes -subj '/CN=AutoParts Business LAN' -keyout "$prefix.key" -out "$prefix.csr" *> "$prefix.log"
      Confirm-Exit 'Prepare shop certificate'
      $serial='0x'+[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(16))
      & $OpenSsl x509 -req -in "$prefix.csr" -CA (Join-Path $root 'android-ca.crt') -CAkey (Join-Path $root 'android-ca.key') -set_serial $serial -days 365 -extfile "$prefix.ext" -out "$prefix.crt" -passin env:AUTOPARTS_KEY_PASSWORD *>> "$prefix.log"
      Confirm-Exit 'Sign shop certificate'
      & $OpenSsl verify -CAfile (Join-Path $root 'android-ca.crt') "$prefix.crt" *> $null
      Confirm-Exit 'Verify shop certificate'
      foreach($extension in 'crt','key'){
        $target=Join-Path $root "gateway.$extension"
        if(Test-Path -LiteralPath $target){Copy-Item -LiteralPath $target -Destination "$target.before-$tag"}
        Copy-Item -LiteralPath "$prefix.$extension" -Destination $target -Force
      }
    }
    if(!(Test-Path -LiteralPath (Join-Path $root 'android-release.p12'))){
      $env:AUTOPARTS_KEY_PASSWORD=Read-Secret 'android-signing-passphrase.dpapi'
      & (Join-Path $Jdk 'bin/keytool.exe') -genkeypair -alias autoparts -keyalg RSA -keysize 3072 -validity 3650 -dname 'CN=AutoParts Android' -storetype PKCS12 -keystore (Join-Path $root 'android-release.p12') -storepass:env AUTOPARTS_KEY_PASSWORD -keypass:env AUTOPARTS_KEY_PASSWORD *> (Join-Path $root 'android-signing-setup.log')
      Confirm-Exit 'Create persistent Android signing key'
    }
  }finally{Remove-Item Env:AUTOPARTS_KEY_PASSWORD -ErrorAction SilentlyContinue}
  if(Test-Path -LiteralPath $configuration){Copy-Item -LiteralPath $configuration -Destination "$configuration.before-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())"}
  [IO.File]::WriteAllText($configuration,(@{version=1;address=$selected;port=$Port;origin="https://${selected}:$Port"}|ConvertTo-Json))
}
if($Action -eq 'Stop'){
  $process=Owned-Process
  if($process){Stop-Process -Id $process.Id;$process.WaitForExit(10000)|Out-Null}
  'Android gateway stopped; company records preserved.'
  return
}
if(!(Test-Path -LiteralPath $configuration)){throw 'Run Prepare once before starting Android access'}
$config=Get-Content -Raw -LiteralPath $configuration | ConvertFrom-Json
if($config.version -ne 1 -or !(Private-Address $config.address) -or $config.port -lt 1024 -or $config.port -gt 65535){throw 'Invalid Android connection configuration'}
$process=Owned-Process
if($Action -eq 'Start' -and !$process){
  $current=Select-Address
  if($current -ne $config.address){throw 'Shop address changed: run Prepare, then enter the displayed address in the APK connection settings'}
  $tag=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $job=Start-Process -FilePath (Get-Command node).Source -WorkingDirectory $source -WindowStyle Hidden -ArgumentList @(('"'+$gateway+'"'),('"'+$root+'"'),$config.address,$config.port) -RedirectStandardOutput (Join-Path $root "android-$tag.log") -RedirectStandardError (Join-Path $root "android-$tag.err") -PassThru
  Start-Sleep -Milliseconds 500
  if($job.HasExited){throw 'Android gateway did not start; inspect its private log'}
  [IO.File]::WriteAllText($state,(@{pid=$job.Id;started=$job.StartTime.ToUniversalTime().Ticks}|ConvertTo-Json))
  $process=$job
}
@{online=($null -ne $process);origin=$config.origin;privateNetwork=$true} | ConvertTo-Json -Compress
