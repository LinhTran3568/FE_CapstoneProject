<#
.SYNOPSIS
Builds a directly installable TicketShield Android APK on this Windows computer.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File .\scripts\build-mobile-apk-local.ps1

.EXAMPLE
powershell -ExecutionPolicy Bypass -File .\scripts\build-mobile-apk-local.ps1 -SkipChecks -RegenerateNative

.NOTES
The generated release APK is signed with apps/mobile/debug.keystore so its SHA-1
matches the Android OAuth client used for direct APK distribution. It is not a
Google Play upload build. This script never commits, pushes, or publishes a release.
#>
[CmdletBinding()]
param(
    [switch]$SkipChecks,
    [switch]$RegenerateNative,
    [string]$ApiBaseUrl = 'https://api.ticketshield.id.vn',
    [string]$OrganizerApiBaseUrl = 'https://organizer-api.ticketshield.id.vn'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$scriptDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$repositoryRoot = [System.IO.Path]::GetFullPath((Join-Path $scriptDirectory '..'))
$mobileDirectory = Join-Path $repositoryRoot 'apps\mobile'
$androidDirectory = Join-Path $mobileDirectory 'android'
$sourceKeystore = Join-Path $mobileDirectory 'debug.keystore'
$packageJsonPath = Join-Path $mobileDirectory 'package.json'
$outputDirectory = Join-Path $repositoryRoot 'artifacts\mobile'
$apkPath = Join-Path $outputDirectory 'TicketShield-Android.apk'
$originalPackageJson = [System.IO.File]::ReadAllBytes($packageJsonPath)
$productionEnvironmentVariables = @{
    EXPO_PUBLIC_API_BASE_URL = $ApiBaseUrl.TrimEnd('/')
    EXPO_PUBLIC_ORGANIZER_API_BASE_URL = $OrganizerApiBaseUrl.TrimEnd('/')
    EXPO_PUBLIC_MOCK_ORGANIZER_API_BASE_URL = $OrganizerApiBaseUrl.TrimEnd('/')
    EXPO_PUBLIC_APP_ENV = 'production'
}
$originalEnvironmentVariables = @{}

function Invoke-CheckedCommand {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Description,

        [Parameter(Mandatory = $true)]
        [scriptblock]$Command
    )

    Write-Host "`n==> $Description" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "$Description failed with exit code $LASTEXITCODE."
    }
}

function Resolve-AndroidSdk {
    $candidates = @(
        $env:ANDROID_SDK_ROOT,
        $env:ANDROID_HOME,
        (Join-Path $env:LOCALAPPDATA 'Android\Sdk')
    ) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }

    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath (Join-Path $candidate 'platform-tools')) {
            return [System.IO.Path]::GetFullPath($candidate)
        }
    }

    throw 'Android SDK was not found. Install it from Android Studio > SDK Manager.'
}

function Resolve-JavaHome {
    if (-not [string]::IsNullOrWhiteSpace($env:JAVA_HOME) -and
        (Test-Path -LiteralPath (Join-Path $env:JAVA_HOME 'bin\java.exe'))) {
        return [System.IO.Path]::GetFullPath($env:JAVA_HOME)
    }

    $javaCommand = Get-Command java.exe -ErrorAction SilentlyContinue
    if ($null -ne $javaCommand) {
        return [System.IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $javaCommand.Source) '..'))
    }

    $knownJdk = 'C:\Program Files\Java\jdk-17'
    if (Test-Path -LiteralPath (Join-Path $knownJdk 'bin\java.exe')) {
        return $knownJdk
    }

    throw 'JDK was not found. Install JDK 17 before building the Android app.'
}

function Get-DotEnvValue {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path,

        [Parameter(Mandatory = $true)]
        [string]$Name
    )

    if (-not (Test-Path -LiteralPath $Path)) {
        return $null
    }

    foreach ($line in [System.IO.File]::ReadAllLines($Path)) {
        $trimmed = $line.Trim()
        if ([string]::IsNullOrWhiteSpace($trimmed) -or $trimmed.StartsWith('#')) {
            continue
        }

        $parts = $trimmed.Split('=', 2)
        if ($parts.Count -eq 2 -and $parts[0].Trim() -eq $Name) {
            return $parts[1].Trim().Trim('"').Trim("'")
        }
    }

    return $null
}

if (-not (Test-Path -LiteralPath $mobileDirectory)) {
    throw "Mobile project was not found at: $mobileDirectory"
}

if (-not (Test-Path -LiteralPath $sourceKeystore)) {
    throw "The OAuth-compatible Android keystore was not found at: $sourceKeystore"
}

foreach ($entry in $productionEnvironmentVariables.GetEnumerator()) {
    if (-not [Uri]::IsWellFormedUriString($entry.Value, [UriKind]::Absolute) -and $entry.Key -ne 'EXPO_PUBLIC_APP_ENV') {
        throw "$($entry.Key) must be an absolute HTTPS URL. Received: $($entry.Value)"
    }

    if ($entry.Key -ne 'EXPO_PUBLIC_APP_ENV' -and -not $entry.Value.StartsWith('https://', [StringComparison]::OrdinalIgnoreCase)) {
        throw "$($entry.Key) must use HTTPS for an installable production APK. Received: $($entry.Value)"
    }
}

$googleWebClientId = [Environment]::GetEnvironmentVariable('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID', 'Process')
if ([string]::IsNullOrWhiteSpace($googleWebClientId)) {
    $googleWebClientId = Get-DotEnvValue -Path (Join-Path $mobileDirectory '.env') -Name 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID'
}
if ([string]::IsNullOrWhiteSpace($googleWebClientId)) {
    throw 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is missing. Add the Google OAuth Web Client ID to apps/mobile/.env before building.'
}

foreach ($entry in $productionEnvironmentVariables.GetEnumerator()) {
    $originalEnvironmentVariables[$entry.Key] = [Environment]::GetEnvironmentVariable($entry.Key, 'Process')
    [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, 'Process')
}

$env:ANDROID_SDK_ROOT = Resolve-AndroidSdk
$env:ANDROID_HOME = $env:ANDROID_SDK_ROOT
$env:JAVA_HOME = Resolve-JavaHome
$env:Path = @(
    (Join-Path $env:JAVA_HOME 'bin'),
    (Join-Path $env:ANDROID_SDK_ROOT 'platform-tools'),
    $env:Path
) -join [System.IO.Path]::PathSeparator

Push-Location $mobileDirectory

try {
    Write-Host 'TicketShield local Android APK build' -ForegroundColor Green
    Write-Host "Repository: $repositoryRoot"
    Write-Host "Android SDK: $env:ANDROID_SDK_ROOT"
    Write-Host "Java: $env:JAVA_HOME"
    Write-Host 'Signing: apps/mobile/debug.keystore (direct APK distribution)'
    Write-Host "Environment: $env:EXPO_PUBLIC_APP_ENV"
    Write-Host "Core API: $env:EXPO_PUBLIC_API_BASE_URL"
    Write-Host "Organizer API: $env:EXPO_PUBLIC_ORGANIZER_API_BASE_URL"

    if (-not $SkipChecks) {
        Invoke-CheckedCommand 'Running TypeScript checks' {
            & npm.cmd run typecheck
        }

        Invoke-CheckedCommand 'Running mobile foundation tests' {
            & npm.cmd run test:foundation
        }

        Invoke-CheckedCommand 'Running mobile marketplace tests' {
            & npm.cmd run test:marketplace
        }
    }
    else {
        Write-Warning 'Preflight checks were skipped.'
    }

    if ($RegenerateNative -and (Test-Path -LiteralPath $androidDirectory)) {
        Write-Host "`n==> Regenerating the Android native project" -ForegroundColor Cyan
        & npx.cmd expo prebuild --platform android --clean --no-install
        if ($LASTEXITCODE -ne 0) {
            throw "Expo prebuild failed with exit code $LASTEXITCODE."
        }
    }
    elseif (-not (Test-Path -LiteralPath $androidDirectory)) {
        Invoke-CheckedCommand 'Generating the Android native project' {
            & npx.cmd expo prebuild --platform android --no-install
        }
    }
    else {
        Write-Host "`n==> Reusing the existing Android native project" -ForegroundColor Cyan
        Write-Host 'Use -RegenerateNative after changing Expo plugins or native app configuration.'
    }

    $androidAppDirectory = Join-Path $androidDirectory 'app'
    $nativeKeystore = Join-Path $androidAppDirectory 'debug.keystore'
    $gradleBuildFile = Join-Path $androidAppDirectory 'build.gradle'

    if (-not (Test-Path -LiteralPath $gradleBuildFile)) {
        throw "Android Gradle configuration was not generated: $gradleBuildFile"
    }

    $gradleContent = Get-Content -LiteralPath $gradleBuildFile -Raw
    if ($gradleContent -notmatch 'release\s*\{[\s\S]*?signingConfig\s+signingConfigs\.debug') {
        throw 'The generated release build is not configured to use signingConfigs.debug. Build stopped to prevent an APK with an unexpected OAuth certificate.'
    }

    Copy-Item -LiteralPath $sourceKeystore -Destination $nativeKeystore -Force

    # Gradle does not include Expo public environment variables in the task's
    # up-to-date fingerprint. Remove only generated JS bundle outputs so a new
    # APK cannot silently reuse localhost/10.0.2.2 from an earlier build.
    $generatedBundleDirectory = Join-Path $androidAppDirectory 'build\generated\assets\createBundleReleaseJsAndAssets'
    $generatedSourceMapDirectory = Join-Path $androidAppDirectory 'build\generated\sourcemaps\react\release'
    foreach ($generatedDirectory in @($generatedBundleDirectory, $generatedSourceMapDirectory)) {
        if (Test-Path -LiteralPath $generatedDirectory) {
            Remove-Item -LiteralPath $generatedDirectory -Recurse -Force
        }
    }

    Push-Location $androidDirectory
    try {
        Invoke-CheckedCommand 'Building the local release APK' {
            & .\gradlew.bat --no-daemon assembleRelease
        }
    }
    finally {
        Pop-Location
    }

    $builtApk = Join-Path $androidAppDirectory 'build\outputs\apk\release\app-release.apk'
    $builtBundle = Join-Path $generatedBundleDirectory 'index.android.bundle'
    if (-not (Test-Path -LiteralPath $builtApk)) {
        throw "Gradle completed but the APK was not found at: $builtApk"
    }

    if (-not (Test-Path -LiteralPath $builtBundle)) {
        throw "Gradle completed but the generated JavaScript bundle was not found at: $builtBundle"
    }

    $bundleContent = [System.IO.File]::ReadAllText($builtBundle)
    # The core API is always referenced by the mobile entry bundle. Organizer
    # services may be tree-shaken when the current mobile feature set does not
    # import them, so only validate the mandatory runtime endpoint here.
    foreach ($requiredProductionValue in @(
        $productionEnvironmentVariables.EXPO_PUBLIC_API_BASE_URL
    )) {
        if (-not $bundleContent.Contains($requiredProductionValue)) {
            throw "Production build validation failed: generated bundle does not contain $requiredProductionValue. APK was not copied to artifacts."
        }
    }

    New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null

    if (Test-Path -LiteralPath $apkPath) {
        $timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $backupPath = Join-Path $outputDirectory "TicketShield-Android-previous-$timestamp.apk"
        Move-Item -LiteralPath $apkPath -Destination $backupPath
        Write-Host "Previous APK preserved at: $backupPath" -ForegroundColor Yellow
    }

    Copy-Item -LiteralPath $builtApk -Destination $apkPath -Force

    $apkSizeMb = [Math]::Round((Get-Item -LiteralPath $apkPath).Length / 1MB, 2)
    $sha256 = (Get-FileHash -LiteralPath $apkPath -Algorithm SHA256).Hash

    Write-Host "`nBUILD SUCCESSFUL" -ForegroundColor Green
    Write-Host "APK: $apkPath"
    Write-Host "Size: $apkSizeMb MB"
    Write-Host "SHA-256: $sha256"
    Write-Host "`nUpload this file to the GitHub Release:" -ForegroundColor Cyan
    Write-Host 'https://github.com/LinhTran3568/FE_CapstoneProject/releases'
    Write-Host 'Keep the asset name exactly: TicketShield-Android.apk'
    Write-Host "`nThis script did not commit, push, or publish a GitHub Release."
}
finally {
    Pop-Location

    foreach ($entry in $originalEnvironmentVariables.GetEnumerator()) {
        [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, 'Process')
    }

    # Expo prebuild changes the android/ios npm scripts for bare projects. The
    # repository remains Expo-managed, so keep package.json byte-for-byte intact.
    $currentPackageJson = [System.IO.File]::ReadAllBytes($packageJsonPath)
    if ([Convert]::ToBase64String($currentPackageJson) -ne [Convert]::ToBase64String($originalPackageJson)) {
        [System.IO.File]::WriteAllBytes($packageJsonPath, $originalPackageJson)
        Write-Host 'Restored apps/mobile/package.json after Expo prebuild.' -ForegroundColor Yellow
    }
}
