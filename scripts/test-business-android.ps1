[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$BuildDirectory,
  [Parameter(Mandatory)][string]$SigningKey,
  [ValidatePattern('^emulator-\d+$')][string]$Serial,
  [switch]$CompileOnly,
  [string]$NetworkFixture,
  [string]$Sdk="$env:LOCALAPPDATA/Android/Sdk",
  [string]$Jdk='C:/Program Files/Java/jdk-17'
)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
if(!$env:AUTOPARTS_APK_KEY_PASS){throw 'Signing password environment variable required'}
if(!$CompileOnly -and !$Serial){throw 'Select a disposable emulator with -Serial'}
$root=Split-Path $PSScriptRoot -Parent
$build=[IO.Path]::GetFullPath($BuildDirectory)
$output=Join-Path $build 'verification'
if(Test-Path -LiteralPath $output){throw 'Verification output already exists'}
New-Item -ItemType Directory -Path $output,(Join-Path $output 'classes'),(Join-Path $output 'dex') | Out-Null
$tools=Join-Path $Sdk 'build-tools/34.0.0'
$platform=Join-Path $Sdk 'platforms/android-34/android.jar'
$java=Join-Path $Jdk 'bin/java.exe'
$jar=Join-Path $Jdk 'bin/jar.exe'
function Confirm-Tool([string]$name){if($LASTEXITCODE -ne 0){throw "$name failed"}}
@'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="ma.autoparts.business.verification">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="34" />
  <application android:label="AutoParts verification" android:allowBackup="false" />
  <instrumentation android:name="ma.autoparts.business.NativeChecks" android:targetPackage="ma.autoparts.business" />
  <instrumentation android:name="ma.autoparts.business.NativeNetworkChecks" android:targetPackage="ma.autoparts.business" />
</manifest>
'@ | Set-Content -LiteralPath (Join-Path $output 'AndroidManifest.xml') -Encoding utf8NoBOM
$sources=@(Get-ChildItem -LiteralPath (Join-Path $root 'tests/android') -Filter '*.java' -File | Select-Object -ExpandProperty FullName)
& (Join-Path $Jdk 'bin/javac.exe') -encoding UTF-8 -source 8 -target 8 -classpath "$platform;$build/classes.jar" -d (Join-Path $output 'classes') @sources
Confirm-Tool 'Compile native verification'
& $jar cf (Join-Path $output 'checks.jar') -C (Join-Path $output 'classes') .
Confirm-Tool 'Package verification classes'
& $java -cp (Join-Path $tools 'lib/d8.jar') com.android.tools.r8.D8 --min-api 26 --lib $platform --classpath (Join-Path $build 'classes.jar') --output (Join-Path $output 'dex') (Join-Path $output 'checks.jar')
Confirm-Tool 'Compile verification bytecode'
& (Join-Path $tools 'aapt2.exe') link -I $platform --manifest (Join-Path $output 'AndroidManifest.xml') -o (Join-Path $output 'unsigned.apk')
Confirm-Tool 'Package verification'
& $jar uf (Join-Path $output 'unsigned.apk') -C (Join-Path $output 'dex') classes.dex
Confirm-Tool 'Add verification bytecode'
& (Join-Path $tools 'zipalign.exe') -p -f 4 (Join-Path $output 'unsigned.apk') (Join-Path $output 'aligned.apk')
Confirm-Tool 'Align verification'
& $java -jar (Join-Path $tools 'lib/apksigner.jar') sign --ks $SigningKey --ks-key-alias autoparts --ks-pass env:AUTOPARTS_APK_KEY_PASS --key-pass env:AUTOPARTS_APK_KEY_PASS --out (Join-Path $output 'verification.apk') (Join-Path $output 'aligned.apk')
Confirm-Tool 'Sign verification'
& $java -jar (Join-Path $tools 'lib/apksigner.jar') verify --verbose (Join-Path $output 'verification.apk') | Set-Content -LiteralPath (Join-Path $output 'signature-verification.txt') -Encoding utf8NoBOM
Confirm-Tool 'Verify native test package signature'
if($CompileOnly){'Native test package compiled and signed; device tests NOT RUN.';return}
$adb=Join-Path $Sdk 'platform-tools/adb.exe'
& $adb -s $Serial install -r (Join-Path $build 'AutoParts-Business.apk')
Confirm-Tool 'Install Business on selected emulator'
& $adb -s $Serial install -r (Join-Path $output 'verification.apk')
Confirm-Tool 'Install verification on selected emulator'
$result=& $adb -s $Serial shell am instrument -w ma.autoparts.business.verification/ma.autoparts.business.NativeChecks
Confirm-Tool 'Run native verification'
$result | Set-Content -LiteralPath (Join-Path $output 'native-result.txt') -Encoding utf8NoBOM
if(($result -join "`n") -notmatch 'INSTRUMENTATION_CODE: -1' -or ($result -join "`n") -match 'INSTRUMENTATION_RESULT: failure='){throw 'Native acceptance failed; inspect native-result.txt'}
$result
if($NetworkFixture){
  $fixture=Get-Content -Raw -LiteralPath $NetworkFixture | ConvertFrom-Json
  if($fixture.email -notlike '*@example.invalid' -or $fixture.origin -ne 'https://10.0.2.2:4298'){throw 'Disposable emulator fixture required'}
  $network=& $adb -s $Serial shell am instrument -w -e origin $fixture.origin -e email $fixture.email -e password $fixture.password ma.autoparts.business.verification/ma.autoparts.business.NativeNetworkChecks
  Confirm-Tool 'Run native network verification'
  $network | Set-Content -LiteralPath (Join-Path $output 'network-result.txt') -Encoding utf8NoBOM
  if(($network -join "`n") -notmatch 'INSTRUMENTATION_CODE: -1' -or ($network -join "`n") -match 'INSTRUMENTATION_RESULT: failure='){throw 'Native network acceptance failed; inspect network-result.txt'}
  & $adb -s $Serial pull /sdcard/Android/data/ma.autoparts.business/files/verification (Join-Path $output 'screenshots')
  Confirm-Tool 'Retrieve native screenshots'
  $network
}
