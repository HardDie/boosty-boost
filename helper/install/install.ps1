<#
.SYNOPSIS
Installs the Boosty Boost update helper for the current user (Windows).

.DESCRIPTION
Downloads the helper from GitHub Releases, verifies its SHA-256 against
SHA256SUMS, and registers it with Chrome as a native messaging host.
No admin rights: everything goes to %LOCALAPPDATA% and HKCU.
If the extension folder is empty, it also unpacks the extension there.

Testing only: BOOSTY_BOOST_API_URL and BOOSTY_BOOST_DOWNLOAD_URL replace
the GitHub URLs.

.PARAMETER ExtensionDir
Unpacked extension folder. Default: %LOCALAPPDATA%\BoostyBoost\extension.

.PARAMETER Version
Release to install, X.Y.Z. Default: the latest release.

.PARAMETER Uninstall
Removes the registry key, the host manifest, the helper and its config.

.PARAMETER RemoveExtension
With -Uninstall: also removes the extension folder.

.EXAMPLE
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/HardDie/boosty-boost/main/helper/install/install.ps1)))

.EXAMPLE
.\install.ps1 -ExtensionDir D:\BoostyBoost -Version 1.2.0
#>
[CmdletBinding()]
param(
    [string]$ExtensionDir = '',
    [string]$Version = '',
    [switch]$Uninstall,
    [switch]$RemoveExtension
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
# Invoke-WebRequest is many times slower with the progress bar on PS 5.1.
$ProgressPreference = 'SilentlyContinue'
# PS 5.1 may default to TLS 1.0, which GitHub refuses.
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Repo = 'HardDie/boosty-boost'
$HostName = 'com.harddie.boosty_boost'
$ExtensionOrigin = 'chrome-extension://fndjhinjijfmabehhdgnpdclnhblphhm/'
$BinaryName = 'boosty-boost-helper.exe'
$ConfigName = 'boosty-boost-helper.config.json'
$Asset = 'boosty-boost-helper-windows-amd64.exe'
$ApiUrl = if ($env:BOOSTY_BOOST_API_URL) { $env:BOOSTY_BOOST_API_URL } else { "https://api.github.com/repos/$Repo" }
$DownloadUrl = if ($env:BOOSTY_BOOST_DOWNLOAD_URL) { $env:BOOSTY_BOOST_DOWNLOAD_URL } else { "https://github.com/$Repo/releases/download" }

$InstallDir = Join-Path $env:LOCALAPPDATA 'BoostyBoost'
$ManifestPath = Join-Path $InstallDir "$HostName.json"
$RegistryKeys = @("HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName")
if (Test-Path 'HKCU:\Software\Chromium') {
    $RegistryKeys += "HKCU:\Software\Chromium\NativeMessagingHosts\$HostName"
}

function Write-Utf8File {
    param([string]$Path, [string]$Text)
    # No BOM: Go's JSON decoder rejects it.
    $tmp = "$Path.tmp"
    [IO.File]::WriteAllText($tmp, $Text, (New-Object Text.UTF8Encoding $false))
    Move-Item -LiteralPath $tmp -Destination $Path -Force
}

function Get-Asset {
    param([string]$Name, [string]$Release, [string]$OutFile)
    $url = "$DownloadUrl/v$Release/$Name"
    try {
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $OutFile
    } catch {
        throw "Download failed: $url ($($_.Exception.Message))"
    }
}

function Test-Checksum {
    param([string]$File, [string]$Name, [string]$SumsFile)
    $expected = $null
    foreach ($line in Get-Content -LiteralPath $SumsFile) {
        $parts = $line.Trim() -split '\s+', 2
        if ($parts.Count -eq 2 -and ($parts[1] -eq $Name -or $parts[1] -eq "*$Name")) {
            $expected = $parts[0].ToLowerInvariant()
            break
        }
    }
    if (-not $expected) {
        throw "SHA256SUMS has no entry for $Name"
    }
    $actual = (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -ne $expected) {
        throw "Checksum mismatch for $Name"
    }
    Write-Host "Verified $Name"
}

function Test-EmptyDir {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) {
        return $true
    }
    $item = Get-Item -LiteralPath $Path -Force
    if (-not $item.PSIsContainer) {
        return $false
    }
    return -not (Get-ChildItem -LiteralPath $Path -Force | Select-Object -First 1)
}

function Get-ConfiguredExtensionDir {
    $config = Join-Path $InstallDir $ConfigName
    if (Test-Path -LiteralPath $config) {
        try {
            return (Get-Content -LiteralPath $config -Raw | ConvertFrom-Json).extensionDir
        } catch {
            return $null
        }
    }
    return $null
}

function Install-Helper {
    param([string]$ExtensionDir, [string]$Version)
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("boosty-boost-" + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null
    try {
        $ver = $Version
        if (-not $ver) {
            $latest = Invoke-RestMethod -UseBasicParsing -Uri "$ApiUrl/releases/latest"
            $ver = [string]$latest.tag_name
        }
        $ver = $ver -replace '^v', ''
        if ($ver -notmatch '^\d+\.\d+\.\d+$') {
            throw "Bad version: '$ver' (want X.Y.Z)"
        }
        Write-Host "Installing Boosty Boost helper v$ver (windows-amd64)"

        $extDir = if ($ExtensionDir) { $ExtensionDir } else { Join-Path $InstallDir 'extension' }
        $extDir = [IO.Path]::GetFullPath($extDir)

        $sums = Join-Path $tmp 'SHA256SUMS'
        Get-Asset -Name 'SHA256SUMS' -Release $ver -OutFile $sums
        $binTmp = Join-Path $tmp $Asset
        Get-Asset -Name $Asset -Release $ver -OutFile $binTmp
        Test-Checksum -File $binTmp -Name $Asset -SumsFile $sums

        $firstInstall = $false
        if (Test-EmptyDir -Path $extDir) {
            $zipName = "boosty-boost-chrome-$ver.zip"
            $zip = Join-Path $tmp $zipName
            Get-Asset -Name $zipName -Release $ver -OutFile $zip
            Test-Checksum -File $zip -Name $zipName -SumsFile $sums
            New-Item -ItemType Directory -Path $extDir -Force | Out-Null
            Expand-Archive -LiteralPath $zip -DestinationPath $extDir -Force
            if (-not (Test-Path -LiteralPath (Join-Path $extDir 'manifest.json'))) {
                throw 'The extension zip has no manifest.json'
            }
            Write-Host "Unpacked the extension to $extDir"
            $firstInstall = $true
        } elseif (-not (Test-Path -LiteralPath (Join-Path $extDir 'manifest.json'))) {
            throw "$extDir is not empty and has no manifest.json; pass -ExtensionDir"
        }

        New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
        $binary = Join-Path $InstallDir $BinaryName
        try {
            Move-Item -LiteralPath $binTmp -Destination $binary -Force
        } catch {
            throw "Cannot replace $binary; close the Boosty Boost popup and run again. ($($_.Exception.Message))"
        }
        & $binary --version | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw 'The helper binary does not run on this system'
        }
        Write-Host "Installed $binary"

        $config = [ordered]@{ extensionDir = $extDir; repo = $Repo }
        Write-Utf8File -Path (Join-Path $InstallDir $ConfigName) -Text ($config | ConvertTo-Json)
        Write-Host "Wrote $(Join-Path $InstallDir $ConfigName)"

        $manifest = [ordered]@{
            name            = $HostName
            description     = 'Boosty Boost update helper'
            path            = $binary
            type            = 'stdio'
            allowed_origins = @($ExtensionOrigin)
        }
        Write-Utf8File -Path $ManifestPath -Text ($manifest | ConvertTo-Json)
        Write-Host "Wrote $ManifestPath"

        foreach ($key in $RegistryKeys) {
            New-Item -Path $key -Force | Out-Null
            Set-Item -Path $key -Value $ManifestPath
            Write-Host "Registered $key"
        }

        Write-Host ''
        if ($firstInstall) {
            Write-Host 'One manual step left:'
            Write-Host '  1. Open chrome://extensions and turn on Developer mode.'
            Write-Host "  2. Click 'Load unpacked' and pick: $extDir"
        } else {
            Write-Host 'Done. Reopen the Boosty Boost popup; it shows the helper version.'
        }
    } finally {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Uninstall-Helper {
    param([string]$ExtensionDir, [switch]$RemoveExtension)
    $extDir = if ($ExtensionDir) { $ExtensionDir } else { Get-ConfiguredExtensionDir }
    if (-not $extDir) {
        $extDir = Join-Path $InstallDir 'extension'
    }
    $extDir = [IO.Path]::GetFullPath($extDir)

    foreach ($key in $RegistryKeys) {
        if (Test-Path $key) {
            Remove-Item -Path $key -Recurse -Force
            Write-Host "Removed $key"
        }
    }
    foreach ($file in @($ManifestPath, (Join-Path $InstallDir $BinaryName), (Join-Path $InstallDir $ConfigName))) {
        if (Test-Path -LiteralPath $file) {
            Remove-Item -LiteralPath $file -Force
            Write-Host "Removed $file"
        }
    }

    if ($RemoveExtension) {
        if (Test-Path -LiteralPath (Join-Path $extDir 'manifest.json')) {
            Remove-Item -LiteralPath $extDir -Recurse -Force
            if (Test-Path -LiteralPath "$extDir.bak") {
                Remove-Item -LiteralPath "$extDir.bak" -Recurse -Force
            }
            Write-Host "Removed $extDir"
        } elseif (Test-Path -LiteralPath $extDir) {
            Write-Host "Kept ${extDir}: it has no manifest.json"
        }
    }

    if ((Test-Path -LiteralPath $InstallDir) -and (Test-EmptyDir -Path $InstallDir)) {
        Remove-Item -LiteralPath $InstallDir -Force
    }
    Write-Host 'Uninstalled. Remove Boosty Boost in chrome://extensions if you no longer need it.'
}

if ($RemoveExtension -and -not $Uninstall) {
    throw '-RemoveExtension works only with -Uninstall'
}

if ($Uninstall) {
    Uninstall-Helper -ExtensionDir $ExtensionDir -RemoveExtension:$RemoveExtension
} else {
    Install-Helper -ExtensionDir $ExtensionDir -Version $Version
}
