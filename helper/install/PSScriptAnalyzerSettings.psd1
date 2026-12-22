@{
    Severity     = @('Error', 'Warning', 'Information')
    # install.ps1 talks to a person in a console; Write-Host is the point.
    ExcludeRules = @('PSAvoidUsingWriteHost')
    Rules        = @{
        PSUseCompatibleSyntax = @{
            Enable         = $true
            TargetVersions = @('5.1', '7.0')
        }
    }
}
