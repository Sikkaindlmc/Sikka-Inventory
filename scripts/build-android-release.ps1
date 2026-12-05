$ErrorActionPreference = "Stop"

function ConvertFrom-SecureInput([System.Security.SecureString]$Value) {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try {
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  }
}

$projectRoot = Split-Path -Parent $PSScriptRoot
$keystorePath = Read-Host "Path to your release keystore"
$resolvedKeystorePath = (Resolve-Path -LiteralPath $keystorePath).Path
$keyAlias = Read-Host "Keystore alias"
$storePassword = ConvertFrom-SecureInput (Read-Host "Keystore password" -AsSecureString)
$keyPassword = ConvertFrom-SecureInput (Read-Host "Key password" -AsSecureString)

$env:SIKKA_KEYSTORE_FILE = $resolvedKeystorePath
$env:SIKKA_KEYSTORE_PASSWORD = $storePassword
$env:SIKKA_KEY_ALIAS = $keyAlias
$env:SIKKA_KEY_PASSWORD = $keyPassword

try {
  Push-Location $projectRoot
  try {
    & ".\android\gradlew.bat" -p ".\android" assembleRelease bundleRelease
    if ($LASTEXITCODE -ne 0) {
      throw "Gradle release build failed with exit code $LASTEXITCODE."
    }
  } finally {
    Pop-Location
  }
} finally {
  $env:SIKKA_KEYSTORE_FILE = $null
  $env:SIKKA_KEYSTORE_PASSWORD = $null
  $env:SIKKA_KEY_ALIAS = $null
  $env:SIKKA_KEY_PASSWORD = $null
  $storePassword = $null
  $keyPassword = $null
}

Write-Output "APK: android\app\build\outputs\apk\release\app-release.apk"
Write-Output "AAB: android\app\build\outputs\bundle\release\app-release.aab"
