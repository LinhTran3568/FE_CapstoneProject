<#
.SYNOPSIS
Builds and downloads the latest TicketShield Android APK from Expo EAS.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File .\scripts\build-mobile-apk.ps1

.EXAMPLE
powershell -ExecutionPolicy Bypass -File .\scripts\build-mobile-apk.ps1 -ClearCache

.NOTES
This script never commits, pushes, or publishes a GitHub Release.
#>
[CmdletBinding()]
param(
    [switch]$SkipChecks,
    [switch]$ClearCache
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$scriptDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$repositoryRoot = [System.IO.Path]::GetFullPath((Join-Path $scriptDirectory '..'))
$mobileDirectory = Join-Path $repositoryRoot 'apps\mobile'
$outputDirectory = Join-Path $repositoryRoot 'artifacts\mobile'
$apkPath = Join-Path $outputDirectory 'TicketShield-Android.apk'
$jsonResultPath = [System.IO.Path]::GetTempFileName()
$downloadPath = Join-Path $outputDirectory 'TicketShield-Android.download'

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

if (-not (Test-Path -LiteralPath $mobileDirectory)) {
    throw "Mobile project was not found at: $mobileDirectory"
}

Push-Location $mobileDirectory

try {
    Write-Host 'TicketShield Android APK build' -ForegroundColor Green
    Write-Host "Repository: $repositoryRoot"
    Write-Host 'Profile: preview (production environment, APK output)'

    Invoke-CheckedCommand 'Checking Expo login' {
        & npx.cmd eas-cli@latest whoami
    }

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

        Invoke-CheckedCommand 'Running Expo Doctor' {
            & npx.cmd expo-doctor@latest
        }
    }
    else {
        Write-Warning 'Preflight checks were skipped.'
    }

    $buildArguments = @(
        'eas-cli@latest',
        'build',
        '--platform', 'android',
        '--profile', 'preview',
        '--wait',
        '--json'
    )

    if ($ClearCache) {
        $buildArguments += '--clear-cache'
    }

    Write-Host "`n==> Building Android APK on Expo EAS" -ForegroundColor Cyan
    Write-Host 'This normally takes several minutes. Do not close this terminal.'

    & npx.cmd @buildArguments 1> $jsonResultPath
    if ($LASTEXITCODE -ne 0) {
        throw "Expo EAS build failed with exit code $LASTEXITCODE."
    }

    $jsonResult = Get-Content -LiteralPath $jsonResultPath -Raw | ConvertFrom-Json
    $build = if ($jsonResult -is [System.Array]) { $jsonResult[0] } else { $jsonResult }

    if ($null -eq $build -or $build.status -ne 'FINISHED') {
        $status = if ($null -eq $build) { 'UNKNOWN' } else { $build.status }
        throw "Expo build did not finish successfully. Status: $status"
    }

    $artifactUrl = $build.artifacts.buildUrl
    if ([string]::IsNullOrWhiteSpace($artifactUrl)) {
        throw 'Expo finished the build but did not return an APK URL.'
    }

    New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null

    if (Test-Path -LiteralPath $apkPath) {
        $timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $backupPath = Join-Path $outputDirectory "TicketShield-Android-previous-$timestamp.apk"
        Move-Item -LiteralPath $apkPath -Destination $backupPath
        Write-Host "Previous APK preserved at: $backupPath" -ForegroundColor Yellow
    }

    if (Test-Path -LiteralPath $downloadPath) {
        Remove-Item -LiteralPath $downloadPath -Force
    }

    Write-Host "`n==> Downloading APK" -ForegroundColor Cyan

    $curlCommand = Get-Command 'curl.exe' -ErrorAction SilentlyContinue
    if ($null -ne $curlCommand) {
        & curl.exe --location --fail --retry 3 --output $downloadPath $artifactUrl
        if ($LASTEXITCODE -ne 0) {
            throw "APK download failed with exit code $LASTEXITCODE."
        }
    }
    else {
        Invoke-WebRequest -UseBasicParsing -Uri $artifactUrl -OutFile $downloadPath
    }

    Move-Item -LiteralPath $downloadPath -Destination $apkPath

    $apkSizeMb = [Math]::Round((Get-Item -LiteralPath $apkPath).Length / 1MB, 2)
    $buildPage = "https://expo.dev/accounts/ticketshield-team/projects/ticketshield-mobile/builds/$($build.id)"

    Write-Host "`nBUILD SUCCESSFUL" -ForegroundColor Green
    Write-Host "APK: $apkPath"
    Write-Host "Size: $apkSizeMb MB"
    Write-Host "Version: $($build.appVersion) ($($build.appBuildVersion))"
    Write-Host "Expo build: $buildPage"
    Write-Host "`nUpload this file to a new GitHub Release:" -ForegroundColor Cyan
    Write-Host 'https://github.com/LinhTran3568/FE_CapstoneProject/releases/new'
    Write-Host 'Keep the asset name exactly: TicketShield-Android.apk'
    Write-Host "`nThis script does not commit, push, or publish a GitHub Release."
}
finally {
    Pop-Location

    if (Test-Path -LiteralPath $jsonResultPath) {
        Remove-Item -LiteralPath $jsonResultPath -Force -ErrorAction SilentlyContinue
    }
}
