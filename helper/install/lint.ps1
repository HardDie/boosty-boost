# Lints the PowerShell installer with a pinned PSScriptAnalyzer.
# Run through mise: `mise run helper:lint:scripts`.
$ErrorActionPreference = 'Stop'
$required = [version]'1.25.0'

if (-not (Get-Module -ListAvailable -Name PSScriptAnalyzer | Where-Object Version -EQ $required)) {
    Install-PSResource -Name PSScriptAnalyzer -Version $required.ToString() -Repository PSGallery -Scope CurrentUser -TrustRepository -Quiet
}
Import-Module PSScriptAnalyzer -RequiredVersion $required

$files = Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.ps1'
$findings = @($files | ForEach-Object { Invoke-ScriptAnalyzer -Path $_.FullName -Settings (Join-Path $PSScriptRoot 'PSScriptAnalyzerSettings.psd1') })
$findings | Format-Table -AutoSize -Property Severity, ScriptName, Line, RuleName, Message | Out-String -Width 200 | Write-Output
if ($findings.Count -gt 0) {
    throw "PSScriptAnalyzer: $($findings.Count) finding(s)"
}
Write-Output "PSScriptAnalyzer: $($files.Count) file(s), no findings"
