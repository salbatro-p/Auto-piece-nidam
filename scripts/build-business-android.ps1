[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Server,
  [Parameter(Mandatory)][string]$CompanyCertificate,
  [Parameter(Mandatory)][string]$SigningKey,
  [Parameter(Mandatory)][string]$OutputDirectory,
  [string]$Sdk="$env:LOCALAPPDATA/Android/Sdk",
  [string]$Jdk='C:/Program Files/Java/jdk-17',
  [ValidateRange(1,2147483647)][int]$VersionCode=1
)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
$root=Split-Path $PSScriptRoot -Parent
$android=Join-Path $root 'apps/business/android'
$origin=[uri]$Server
if(!$origin.IsAbsoluteUri -or $origin.Scheme -ne 'https' -or $origin.UserInfo -or $origin.Query -or $origin.Fragment -or $origin.AbsolutePath -ne '/'){
  throw 'A company HTTPS origin is required'
}
if(!$env:AUTOPARTS_APK_KEY_PASS){throw 'Supply the signing password through AUTOPARTS_APK_KEY_PASS'}
foreach($file in $CompanyCertificate,$SigningKey,(Join-Path $Sdk 'platforms/android-34/android.jar')){
  if(!(Test-Path -LiteralPath $file -PathType Leaf)){throw 'A required build file is missing'}
}
$output=[IO.Path]::GetFullPath($OutputDirectory)
if(Test-Path -LiteralPath $output){throw 'Choose a new output directory'}
New-Item -ItemType Directory -Path $output | Out-Null
$tools=Join-Path $Sdk 'build-tools/34.0.0'
$androidJar=Join-Path $Sdk 'platforms/android-34/android.jar'
$java=Join-Path $Jdk 'bin/java.exe'
$javac=Join-Path $Jdk 'bin/javac.exe'
$jar=Join-Path $Jdk 'bin/jar.exe'
function Confirm-Tool([string]$step){if($LASTEXITCODE -ne 0){throw "$step failed"}}
foreach($directory in 'res','res/xml','res/raw','assets','classes','dex'){
  New-Item -ItemType Directory -Path (Join-Path $output $directory) | Out-Null
}
Copy-Item -LiteralPath (Join-Path $android 'res/drawable') -Destination (Join-Path $output 'res') -Recurse
Copy-Item -LiteralPath $CompanyCertificate -Destination (Join-Path $output 'res/raw/company_ca.pem')
Copy-Item -LiteralPath (Join-Path $root 'packages/i18n/src/data/casablanca.json') -Destination (Join-Path $output 'assets/casablanca.json')
$timezonePackage = node -p "require.resolve('moment-timezone/package.json',{paths:[process.argv[1]]})" $root
Confirm-Tool 'Locate timezone licence'
Copy-Item -LiteralPath (Join-Path (Split-Path $timezonePackage -Parent) 'LICENSE') -Destination (Join-Path $output 'assets/timezone-license.txt')
@'
<network-security-config>
  <base-config cleartextTrafficPermitted="false">
    <trust-anchors>
      <certificates src="system"/>
      <certificates src="@raw/company_ca"/>
    </trust-anchors>
  </base-config>
</network-security-config>
'@ | Set-Content -LiteralPath (Join-Path $output 'res/xml/network_security_config.xml') -Encoding utf8NoBOM
$uri=$origin.GetLeftPart([UriPartial]::Authority)
"package ma.autoparts.business; final class BuildSettings { static final String SERVER = `"$uri`"; private BuildSettings() {} }" |
  Set-Content -LiteralPath (Join-Path $output 'BuildSettings.java') -Encoding utf8NoBOM
$manifest=Get-Content -Raw -LiteralPath (Join-Path $android 'AndroidManifest.xml')
$manifest.Replace('android:versionCode="1"',"android:versionCode=`"$VersionCode`"") |
  Set-Content -LiteralPath (Join-Path $output 'AndroidManifest.xml') -Encoding utf8NoBOM
$asset=Join-Path $output 'assets/merchandise-types.json'
$env:AUTOPARTS_TYPE_ASSET=$asset
Push-Location -LiteralPath $root
try{
  $commit=git rev-parse HEAD
  Confirm-Tool 'Identify Android source'
  $dirty=[bool](git status --porcelain)
  Confirm-Tool 'Inspect Android source state'
  $previousNodeEnv=$env:NODE_ENV
  try{
    $env:NODE_ENV='production'
    & npm.cmd run build
    Confirm-Tool 'Build complete Business interface'
  }finally{
    if($null -eq $previousNodeEnv){Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue}else{$env:NODE_ENV=$previousNodeEnv}
  }
  $env:AUTOPARTS_WEB_ASSET=Join-Path $output 'assets/business'
  node --input-type=module -e "import{cp}from'node:fs/promises';await cp('apps/business/dist',process.env.AUTOPARTS_WEB_ASSET,{recursive:true,filter:p=>!p.endsWith('.map')});"
  Confirm-Tool 'Bundle complete Business interface'
  $sourceHashes=[ordered]@{}
  foreach($file in @(Get-ChildItem -LiteralPath (Join-Path $android 'src') -Recurse -File)){
    $sourceHashes[[IO.Path]::GetRelativePath($root,$file.FullName).Replace('\','/')]=(Get-FileHash -LiteralPath $file.FullName).Hash.ToLower()
  }
  [ordered]@{commit=$commit;dirty=$dirty;versionCode=$VersionCode;source=$sourceHashes} | ConvertTo-Json -Depth 4 |
    Set-Content -LiteralPath (Join-Path $output 'assets/release.json') -Encoding utf8NoBOM
  node --import=tsx --input-type=module -e "import{merchandiseTypes}from'./packages/contracts/src/assortment.ts';import{writeFileSync}from'node:fs';writeFileSync(process.env.AUTOPARTS_TYPE_ASSET,JSON.stringify(merchandiseTypes));"
  Confirm-Tool 'Build translated parts directory'
  $sources=@(Get-ChildItem -LiteralPath (Join-Path $android 'src') -Filter '*.java' -Recurse -File | Select-Object -ExpandProperty FullName)
  $sources+=Join-Path $output 'BuildSettings.java'
  & $javac -encoding UTF-8 -source 8 -target 8 -classpath $androidJar -d (Join-Path $output 'classes') @sources
  Confirm-Tool 'Compile Android source'
  & $jar cf (Join-Path $output 'classes.jar') -C (Join-Path $output 'classes') .
  Confirm-Tool 'Package Android classes'
  & $java -cp (Join-Path $tools 'lib/d8.jar') com.android.tools.r8.D8 --min-api 26 --lib $androidJar --output (Join-Path $output 'dex') (Join-Path $output 'classes.jar')
  Confirm-Tool 'Compile Android bytecode'
  & (Join-Path $tools 'aapt2.exe') compile --dir (Join-Path $output 'res') -o (Join-Path $output 'resources.zip')
  Confirm-Tool 'Compile Android resources'
  & (Join-Path $tools 'aapt2.exe') link -I $androidJar --manifest (Join-Path $output 'AndroidManifest.xml') -o (Join-Path $output 'unsigned.apk') (Join-Path $output 'resources.zip')
  Confirm-Tool 'Package Android application'
  # JAR writes portable ZIP separators. This aapt2 Windows version emitted backslashes
  # for nested -A entries, which AssetManager could not read on Android.
  & $jar uf (Join-Path $output 'unsigned.apk') -C (Join-Path $output 'dex') classes.dex -C $output assets
  Confirm-Tool 'Add Android bytecode and portable assets'
  & node --import=tsx scripts/verify-business-android-assets.ts (Join-Path $output 'unsigned.apk') (Join-Path $output 'asset-verification.json')
  Confirm-Tool 'Verify Android-readable Business assets'
  & (Join-Path $tools 'zipalign.exe') -p -f 4 (Join-Path $output 'unsigned.apk') (Join-Path $output 'aligned.apk')
  Confirm-Tool 'Align Android package'
  $apk=Join-Path $output 'AutoParts-Business.apk'
  & $java -jar (Join-Path $tools 'lib/apksigner.jar') sign --ks $SigningKey --ks-key-alias autoparts --ks-pass env:AUTOPARTS_APK_KEY_PASS --key-pass env:AUTOPARTS_APK_KEY_PASS --out $apk (Join-Path $output 'aligned.apk')
  Confirm-Tool 'Sign Android application'
  & $java -jar (Join-Path $tools 'lib/apksigner.jar') verify --verbose --print-certs $apk | Set-Content -LiteralPath (Join-Path $output 'signature-verification.txt') -Encoding utf8NoBOM
  Confirm-Tool 'Verify Android signature'
  & (Join-Path $tools 'aapt2.exe') dump badging $apk | Set-Content -LiteralPath (Join-Path $output 'package-verification.txt') -Encoding utf8NoBOM
  Confirm-Tool 'Verify Android package'
  [ordered]@{versionCode=$VersionCode;sourceCommit=$commit;sourceDirty=$dirty;company=$uri;apk=$apk;sha256=(Get-FileHash -LiteralPath $apk).Hash.ToLower();bytes=(Get-Item -LiteralPath $apk).Length;minSdk=26;targetSdk=34} |
    ConvertTo-Json | Set-Content -LiteralPath (Join-Path $output 'build-result.json') -Encoding utf8NoBOM
  Get-Content -LiteralPath (Join-Path $output 'build-result.json')
}finally{
  Pop-Location
  Remove-Item Env:AUTOPARTS_TYPE_ASSET -ErrorAction SilentlyContinue
  Remove-Item Env:AUTOPARTS_WEB_ASSET -ErrorAction SilentlyContinue
}
